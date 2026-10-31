"""Product master maintenance in short database transactions."""

from datetime import UTC, datetime

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.database.models.orders import PurchaseOrderItem
from ...infra.database.models.products import Product, ProductDiscountSlab
from ..line_checks.service import refresh_pending_line_checks
from ..processing.service import utc_database_now
from .contracts import DiscountSlab, ProductDetails, ProductInput, ProductList, ProductSummary


class ProductService:
    """SKUs are unique ignoring case and surrounding spaces; slabs are always saved as a complete set."""

    def __init__(self, factory: sessionmaker[Session]) -> None:
        self.factory = factory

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

    def _summary_data(self, product: Product) -> dict[str, object]:
        return {
            "id": product.id,
            "sku": product.sku,
            "name": product.name,
            "uom": product.uom,
            "shipper_size": product.shipper_size,
            "list_price": product.list_price,
            "updated_at": self._timestamp(product.updated_at),
        }

    def _details(self, session: Session, product: Product) -> ProductDetails:
        slabs = session.scalars(
            select(ProductDiscountSlab)
            .where(ProductDiscountSlab.product_id == product.id)
            .order_by(ProductDiscountSlab.min_quantity)
        ).all()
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

    def create_product(self, body: ProductInput) -> ProductDetails:
        try:
            with self.factory.begin() as session:
                self._ensure_unique_sku(session, body.sku)
                product = Product(
                    sku=body.sku,
                    name=body.name,
                    uom=body.uom,
                    shipper_size=body.shipper_size,
                    list_price=body.list_price,
                )
                session.add(product)
                session.flush()
                self._replace_slabs(session, product.id, body)
                # Requests waiting for review may now match this product.
                refresh_pending_line_checks(session, [product.sku], now=utc_database_now())
                product_id = product.id
        except IntegrityError as exc:
            # A concurrent request may insert the same SKU between the check and the commit.
            raise self._duplicate_sku() from exc
        return self.get_product(product_id)

    def update_product(self, product_id: int, body: ProductInput) -> ProductDetails:
        try:
            with self.factory.begin() as session:
                product = self._product(session, product_id, lock=True)
                self._ensure_unique_sku(session, body.sku, exclude_id=product.id)
                old_sku = product.sku
                product.sku = body.sku
                product.name = body.name
                product.uom = body.uom
                product.shipper_size = body.shipper_size
                product.list_price = body.list_price
                self._replace_slabs(session, product.id, body)
                # Lines with the old SKU lose the product when it is renamed; lines with the new one gain it.
                refresh_pending_line_checks(session, [old_sku, product.sku], now=utc_database_now())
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
            # Slabs are removed by the ON DELETE CASCADE foreign key.
            session.execute(delete(Product).where(Product.id == product_id))
            # Lines of requests waiting for review that used it become not supplied.
            refresh_pending_line_checks(session, [sku], now=utc_database_now())
