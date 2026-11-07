"""Validated immutable image files and the original demo image mapping."""

import logging
import re
import warnings
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from filelock import FileLock
from PIL import Image, ImageOps, UnidentifiedImageError

from ...api.errors import ApiException

MAX_IMAGE_BYTES = 5 * 1024 * 1024


def product_image_url(product_id: int, image_file: str | None) -> str | None:
    """The API address of a product's image; the file name versions it, so a replaced image is fetched again."""
    return f"/api/v1/products/{product_id}/image?v={image_file}" if image_file else None


PRESETS = {
    "1335884": "01_1335884_LOCTITE_243_50ml.png",
    "135462": "02_135462_LOCTITE_454_20g.png",
    "1367281": "03_1367281_LOCTITE_263_50ml.png",
    "1511183": "04_1511183_LOCTITE_263_250ml.png",
    "1669715": "05_1669715_LOCTITE_401_20g.png",
    "271857": "06_271857_LOCTITE_460_20g.png",
    "2789092": "07_2789092_TEROSON_BOND_180_310ml.png",
    "2969712": "08_2969712_TEROSON_MS_934_310ml.png",
    "446180": "09_446180_TECHNOMELT_SUPRA_100_25kg.png",
    "848742": "10_848742_LOCTITE_577_50ml.png",
}
logger = logging.getLogger(__name__)


class ProductImageStorage:
    def __init__(self, root: Path, presets: Path) -> None:
        self.root = root.resolve()
        self.presets = presets.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = FileLock(self.root / ".images.lock", timeout=30)

    def path(self, filename: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{32}\.png", filename):
            raise ValueError("Invalid product image filename")
        path = self.root / filename
        if path.is_symlink() or path.resolve().parent != self.root:
            raise ValueError("Invalid product image path")
        return path

    def stage(self, content: bytes) -> str:
        if len(content) > MAX_IMAGE_BYTES:
            raise ApiException(413, "Image too large", "Choose an image up to 5 MB.", "products.image_too_large")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(BytesIO(content)) as source:
                    if source.format not in {"PNG", "JPEG", "WEBP"} or source.width * source.height > 16_000_000:
                        raise ValueError("Unsupported image")
                    source.load()
                    image = ImageOps.exif_transpose(source).convert("RGBA")
                    image.thumbnail((1600, 1600))
                    output = BytesIO()
                    image.save(output, format="PNG")
        except (
            UnidentifiedImageError,
            SyntaxError,
            OSError,
            ValueError,
            Image.DecompressionBombWarning,
            Image.DecompressionBombError,
        ):
            raise ApiException(
                422,
                "Invalid image",
                "Choose a valid PNG, JPEG or WebP image up to 16 megapixels.",
                "products.invalid_image",
            ) from None
        self.root.mkdir(parents=True, exist_ok=True)
        name = f"{uuid4().hex}.png"
        # A unique name becomes visible only after the complete file is written.
        self.path(name).write_bytes(output.getvalue())
        return name

    def prepare_presets(self) -> dict[str, str | None]:
        result = {}
        for sku, filename in PRESETS.items():
            source = self.presets / filename
            if not source.is_file():
                logger.warning("Preset product image is missing for SKU %s", sku)
                result[sku] = None
            else:
                result[sku] = self.stage(source.read_bytes())
        return result

    def cleanup(self, referenced: set[str]) -> tuple[int, int]:
        removed = failures = 0
        try:
            candidates = list(self.root.iterdir()) if self.root.is_dir() else []
        except OSError:
            return 0, 1
        for path in candidates:
            if not re.fullmatch(r"[0-9a-f]{32}\.png", path.name) or path.name in referenced:
                continue
            try:
                self.path(path.name).unlink(missing_ok=True)
                removed += 1
            except OSError, ValueError:
                failures += 1
                logger.warning("Product image cleanup failed")
        return removed, failures
