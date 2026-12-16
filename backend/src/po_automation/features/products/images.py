"""Validated immutable files for manually uploaded product images."""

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


def product_image_url(product_id: int, image_file: str | None, image_url: str | None = None) -> str | None:
    """The API address of a product's image; the file name versions it, so a replaced image is fetched again."""
    return f"/api/v1/products/{product_id}/image?v={image_file}" if image_file else image_url


logger = logging.getLogger(__name__)


class ProductImageStorage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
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
