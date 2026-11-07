"""Attach preset files after the product master SQL seed has been loaded."""

from ...config import load_settings
from ...infra.database.session import Database
from .images import ProductImageStorage
from .service import ProductService


def main() -> None:
    settings = load_settings()
    if settings.database_url is None:
        raise RuntimeError("APP_DATABASE_URL is required.")
    database = Database(settings.database_url)
    try:
        service = ProductService(
            database.session_factory,
            ProductImageStorage(settings.product_image_dir, settings.product_image_presets_dir),
        )
        service.seed_images()
        print("Preset product image seeding completed.")
    finally:
        database.dispose()


if __name__ == "__main__":
    main()
