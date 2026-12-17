"""Product master maintenance in short database transactions."""

import logging
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.database.models.orders import PurchaseOrderItem
from ...infra.database.models.products import Product, ProductDiscountSlab, ProductUnitConversion
from ..line_checks.service import refresh_pending_line_checks
from ..processing.service import utc_database_now
from .contracts import (
    DiscountSlab,
    ProductDetails,
    ProductInput,
    ProductList,
    ProductSummary,
    UnitConversion,
    normalize_unit,
)
from .images import ProductImageStorage, product_image_url
from .imports import ImportResult, ProductImport


class ProductService:
    """SKUs are unique ignoring case and surrounding spaces; slabs are always saved as a complete set."""

    def __init__(self, factory: sessionmaker[Session], images: ProductImageStorage | None = None) -> None:
        self.factory = factory
        self.images = images or ProductImageStorage(Path(__file__).resolve().parents[4] / "data/product-images")

    @staticmethod
    def _dto[T: ApiSchema](schema: type[T], **data: object) -> T:
        return schema.model_validate(data, by_name=True)

    @staticmethod
    def _timestamp(value: datetime) -> datetime:
        return value.replace(tzinfo=UTC)

    @staticmethod
    def _not_found() -> ApiException:
        return ApiException(404, "Not found", "Product was not found.", "products.not_found")

    @staticmethod
    def _duplicate_sku() -> ApiException:
        return ApiException(409, "Duplicate SKU", "A product with this SKU already exists.", "products.duplicate_sku")

    def _product(self, session: Session, product_id: int, *, lock: bool = False) -> Product:
        query = select(Product).where(Product.id == product_id)
        product = session.scalar(query.with_for_update() if lock else query)
        if product is None:
            raise self._not_found()
        return product

    def _ensure_unique_sku(self, session: Session, sku: str, *, exclude_id: int | None = None) -> None:
        query = select(Product.id).where(func.lower(Product.sku) == sku.lower())
        if exclude_id is not None:
            query = query.where(Product.id != exclude_id)
        if session.scalar(query.limit(1)) is not None:
            raise self._duplicate_sku()

    @staticmethod
    def _replace_slabs(session: Session, product_id: int, body: ProductInput) -> None:
        session.execute(delete(ProductDiscountSlab).where(ProductDiscountSlab.product_id == product_id))
        session.flush()
        session.add_all(
            ProductDiscountSlab(
                product_id=product_id,
                min_quantity=slab.min_quantity,
                max_quantity=slab.max_quantity,
                discount_pct=slab.discount_pct,
            )
            for slab in sorted(body.discount_slabs, key=lambda slab: slab.min_quantity)
        )

    @staticmethod
    def _replace_conversions(session: Session, product_id: int, conversions: list[UnitConversion]) -> None:
        session.execute(delete(ProductUnitConversion).where(ProductUnitConversion.product_id == product_id))
        session.add_all(
            ProductUnitConversion(
                product_id=product_id,
                alternate_unit=rule.alternate_unit,
                unit_key=normalize_unit(rule.alternate_unit),
                factor=rule.factor,
            )
            for rule in conversions
        )
        session.flush()

    def _summary_data(self, product: Product) -> dict[str, object]:
        return {
            "id": product.id,
            "image_url": product_image_url(product.id, product.image_file, product.image_url),
            "sku": product.sku,
            "name": product.name,
            "uom": product.uom,
            "shipper_size": product.shipper_size,
            "list_price": product.list_price,
            "tax_rate": product.tax_rate,
            "updated_at": self._timestamp(product.updated_at),
        }

    def _details(self, session: Session, product: Product) -> ProductDetails:
        slabs = session.scalars(
            select(ProductDiscountSlab)
            .where(ProductDiscountSlab.product_id == product.id)
            .order_by(ProductDiscountSlab.min_quantity)
        ).all()
        conversions = session.scalars(
            select(ProductUnitConversion)
            .where(ProductUnitConversion.product_id == product.id)
            .order_by(ProductUnitConversion.id)
        )
        return self._dto(
            ProductDetails,
            **self._summary_data(product),
            created_at=self._timestamp(product.created_at),
            discount_slabs=[
                self._dto(
                    DiscountSlab,
                    id=slab.id,
                    min_quantity=slab.min_quantity,
                    max_quantity=slab.max_quantity,
                    discount_pct=slab.discount_pct,
                )
                for slab in slabs
            ],
            unit_conversions=[
                self._dto(UnitConversion, alternate_unit=rule.alternate_unit, factor=rule.factor)
                for rule in conversions
            ],
        )

    def list_products(self, *, search: str | None, page: int, page_size: int) -> ProductList:
        conditions = []
        if search and search.strip():
            escaped = search.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
            pattern = f"%{escaped}%"
            conditions.append(or_(Product.sku.ilike(pattern, escape="\\"), Product.name.ilike(pattern, escape="\\")))
        with self.factory() as session:
            total = session.scalar(select(func.count()).select_from(Product).where(*conditions)) or 0
            products = session.scalars(
                select(Product)
                .where(*conditions)
                .order_by(func.lower(Product.sku), Product.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            return self._dto(
                ProductList,
                items=[self._dto(ProductSummary, **self._summary_data(product)) for product in products],
                page=page,
                page_size=page_size,
                total=total,
                total_pages=(total + page_size - 1) // page_size,
            )

    def get_product(self, product_id: int) -> ProductDetails:
        with self.factory() as session:
            return self._details(session, self._product(session, product_id))

    def create_in_session(self, session: Session, body: ProductInput, *, image_file: str | None = None) -> Product:
        self._ensure_unique_sku(session, body.sku)
        product = Product(
            image_file=image_file,
            sku=body.sku,
            name=body.name,
            uom=body.uom,
            shipper_size=body.shipper_size,
            list_price=body.list_price,
            tax_rate=body.tax_rate,
        )
        session.add(product)
        session.flush()
        self._replace_slabs(session, product.id, body)
        self._replace_conversions(session, product.id, body.unit_conversions)
        return product

    def create_product(self, body: ProductInput, *, image_file: str | None = None) -> ProductDetails:
        try:
            with self.factory.begin() as session:
                product = self.create_in_session(session, body, image_file=image_file)
                # Requests waiting for review may now match this product.
                refresh_pending_line_checks(session, [product.sku], now=utc_database_now())
                product_id = product.id
        except IntegrityError as exc:
            # A concurrent request may insert the same SKU between the check and the commit.
            raise self._duplicate_sku() from exc
        return self.get_product(product_id)

    def import_products(self, body: ProductImport) -> ImportResult:
        # Use the same guard as reset and image writes. All rows commit together.
        with self.images.lock:
            try:
                with self.factory.begin() as session:
                    for item in body.products:
                        try:
                            self._ensure_unique_sku(session, item.sku)
                        except ApiException as exc:
                            raise ApiException(
                                409,
                                "Import blocked",
                                f"Nothing was imported. SKU {item.sku} already exists. Remove it from the file or use a different SKU.",
                                "products.duplicate_sku",
                            ) from exc
                        product = Product(
                            sku=item.sku,
                            name=item.name,
                            uom=item.uom,
                            shipper_size=item.shipper_size,
                            list_price=item.list_price,
                            tax_rate=item.tax_rate,
                            image_url=str(item.image_url) if item.image_url else None,
                        )
                        session.add(product)
                        session.flush()
                        self._replace_slabs(session, product.id, item)
                        self._replace_conversions(session, product.id, item.unit_conversions)
                    refresh_pending_line_checks(session, [item.sku for item in body.products], now=utc_database_now())
            except IntegrityError as exc:
                raise self._duplicate_sku() from exc
        return ImportResult(imported=len(body.products))

    def update_product(
        self, product_id: int, body: ProductInput, *, image_file: str | None = None, change_image: bool = False
    ) -> ProductDetails:
        try:
            with self.factory.begin() as session:
                product = self._product(session, product_id, lock=True)
                self._ensure_unique_sku(session, body.sku, exclude_id=product.id)
                old_sku = product.sku
                if change_image:
                    product.image_file = image_file
                    product.image_url = None
                    product.updated_at = utc_database_now()
                has_conversion_update = "unit_conversions" in body.model_fields_set
                if not has_conversion_update and normalize_unit(body.uom) != normalize_unit(product.uom):
                    conversion = select(ProductUnitConversion.id).where(ProductUnitConversion.product_id == product.id)
                    if session.scalar(conversion.limit(1)) is not None:
                        raise ApiException(
                            422,
                            "Review unit conversions",
                            "Supply updated conversion rules when changing the product's standard unit.",
                            "products.conversions_required",
                        )
                product.sku = body.sku
                product.name = body.name
                product.uom = body.uom
                product.shipper_size = body.shipper_size
                product.list_price = body.list_price
                product.tax_rate = body.tax_rate
                self._replace_slabs(session, product.id, body)
                now = utc_database_now()
                if has_conversion_update:
                    self._replace_conversions(session, product.id, body.unit_conversions)
                    product.updated_at = now
                # Lines with the old SKU lose the product when it is renamed; lines with the new one gain it.
                refresh_pending_line_checks(session, [old_sku, product.sku], now=now)
        except IntegrityError as exc:
            raise self._duplicate_sku() from exc
        return self.get_product(product_id)

    def delete_product(self, product_id: int) -> None:
        with self.factory.begin() as session:
            product = self._product(session, product_id, lock=True)
            ordered = select(PurchaseOrderItem.id).where(PurchaseOrderItem.product_id == product.id).limit(1)
            if session.scalar(ordered) is not None:
                raise ApiException(
                    409,
                    "Product in use",
                    "A product used by a purchase order cannot be deleted.",
                    "products.in_use",
                )
            sku = product.sku
            # Slabs and conversion rules are removed by their foreign keys.
            session.execute(delete(Product).where(Product.id == product_id))
            # Lines of requests waiting for review that used it become not supplied.
            refresh_pending_line_checks(session, [sku], now=utc_database_now())

    def image_path(self, product_id: int) -> Path:
        with self.factory() as session:
            product = self._product(session, product_id)
            if not product.image_file:
                raise self._not_found()
            path = self.images.path(product.image_file)
            if not path.is_file():
                raise self._not_found()
            return path

    def cleanup_images(self) -> tuple[int, int]:
        with self.factory() as session:
            referenced = set(session.scalars(select(Product.image_file).where(Product.image_file.is_not(None))))
        return self.images.cleanup({name for name in referenced if name is not None})

    def save_with_image(
        self, body: ProductInput, product_id: int | None, content: bytes | None, remove: bool
    ) -> ProductDetails:
        with self.images.lock:
            name = self.images.stage(content) if content is not None else None
            try:
                if product_id is None:
                    result = self.create_product(body, image_file=name)
                else:
                    result = self.update_product(
                        product_id, body, image_file=name, change_image=content is not None or remove
                    )
            except Exception:
                # A failure while reading the saved response may occur after commit.
                # Delete files only after checking the actual database references.
                try:
                    self.cleanup_images()
                except Exception:
                    logging.getLogger(__name__).warning("Staged product image cleanup deferred.")
                raise
            _, failures = self.cleanup_images()
            if failures:
                logging.getLogger(__name__).warning(
                    "Product saved with incomplete image cleanup; demo reset can retry cleanup."
                )
            return result
