"""Store delivery plans and the packing basis of accepted order lines."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import context, op

revision = "0013_delivery_plans"
down_revision = "0012_line_unit_check"
branch_labels = None
depends_on = None

ID = sa.BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
DATETIME = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
UINT = mysql.INTEGER(unsigned=True)
PACKING_BASIS = (
    "(planning_uom IS NULL AND shipper_size_snapshot IS NULL AND packing_policy IS NULL) OR "
    "(planning_uom IS NOT NULL AND TRIM(planning_uom) <> '' AND "
    "shipper_size_snapshot IS NOT NULL AND shipper_size_snapshot >= 1 AND "
    "packing_policy IS NOT NULL AND packing_policy IN ('FULL_SHIPPERS', 'PARTIAL_ALLOWED'))"
)


def _timestamps() -> tuple[sa.Column, sa.Column]:
    return (
        sa.Column("created_at", DATETIME, server_default=sa.text("CURRENT_TIMESTAMP(6)"), nullable=False),
        sa.Column(
            "updated_at",
            DATETIME,
            server_default=sa.text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
            nullable=False,
        ),
    )


def upgrade():
    # Existing orders keep an unknown packing basis until it can be confirmed.
    op.add_column("purchase_order_items", sa.Column("planning_uom", sa.String(40), nullable=True))
    op.add_column("purchase_order_items", sa.Column("shipper_size_snapshot", UINT, nullable=True))
    op.add_column(
        "purchase_order_items",
        sa.Column(
            "packing_policy",
            sa.String(24).with_variant(mysql.VARCHAR(24, charset="ascii", collation="ascii_bin"), "mysql"),
            nullable=True,
        ),
    )
    op.create_unique_constraint("uq_poi_id_order", "purchase_order_items", ["id", "purchase_order_id"])
    op.create_check_constraint(op.f("ck_purchase_order_items_poi_packing_basis"), "purchase_order_items", PACKING_BASIS)

    op.create_table(
        "delivery_plans",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("purchase_order_id", ID, nullable=False),
        sa.Column(
            "status",
            sa.String(16).with_variant(mysql.VARCHAR(16, charset="ascii", collation="ascii_bin"), "mysql"),
            server_default="DRAFT",
            nullable=False,
        ),
        sa.Column("split_reason", sa.Text(), nullable=True),
        sa.Column("revision", UINT, server_default=sa.text("1"), nullable=False),
        sa.Column("confirmed_at", DATETIME, nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_delivery_plans")),
        sa.UniqueConstraint("purchase_order_id", name="uq_dp_order"),
        sa.UniqueConstraint("id", "purchase_order_id", name="uq_dp_id_order"),
        sa.ForeignKeyConstraint(
            ["purchase_order_id"],
            ["purchase_orders.id"],
            name=op.f("fk_delivery_plans_purchase_order_id_purchase_orders"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("revision >= 1", name=op.f("ck_delivery_plans_dp_revision")),
        sa.CheckConstraint(
            "(status = 'DRAFT' AND confirmed_at IS NULL) OR (status = 'CONFIRMED' AND confirmed_at IS NOT NULL)",
            name=op.f("ck_delivery_plans_dp_confirmation"),
        ),
        mysql_engine="InnoDB",
    )
    op.create_table(
        "planned_deliveries",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("plan_id", ID, nullable=False),
        sa.Column("purchase_order_id", ID, nullable=False),
        sa.Column("sequence_no", UINT, nullable=False),
        sa.Column("planned_delivery_date", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_planned_deliveries")),
        sa.UniqueConstraint("plan_id", "sequence_no", name="uq_pd_plan_sequence"),
        sa.UniqueConstraint("id", "purchase_order_id", name="uq_pd_id_order"),
        sa.ForeignKeyConstraint(
            ["plan_id", "purchase_order_id"],
            ["delivery_plans.id", "delivery_plans.purchase_order_id"],
            name="fk_pd_plan_order",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("sequence_no > 0", name=op.f("ck_planned_deliveries_pd_sequence")),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_pd_order", "planned_deliveries", ["purchase_order_id"])
    op.create_table(
        "planned_delivery_items",
        sa.Column("id", ID, autoincrement=True, nullable=False),
        sa.Column("planned_delivery_id", ID, nullable=False),
        sa.Column("purchase_order_id", ID, nullable=False),
        sa.Column("purchase_order_item_id", ID, nullable=False),
        sa.Column("quantity", mysql.DECIMAL(18, 3), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_planned_delivery_items")),
        sa.UniqueConstraint("planned_delivery_id", "purchase_order_item_id", name="uq_pdi_delivery_item"),
        sa.ForeignKeyConstraint(
            ["planned_delivery_id", "purchase_order_id"],
            ["planned_deliveries.id", "planned_deliveries.purchase_order_id"],
            name="fk_pdi_delivery_order",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_order_item_id", "purchase_order_id"],
            ["purchase_order_items.id", "purchase_order_items.purchase_order_id"],
            name="fk_pdi_item_order",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_planned_delivery_items_pdi_quantity")),
        mysql_engine="InnoDB",
    )
    op.create_index("idx_pdi_order", "planned_delivery_items", ["purchase_order_id"])


def downgrade():
    if not context.is_offline_mode():
        connection = op.get_bind()
        if connection.scalar(sa.text("SELECT 1 FROM delivery_plans LIMIT 1")) or connection.scalar(
            sa.text("SELECT 1 FROM purchase_order_items WHERE planning_uom IS NOT NULL LIMIT 1")
        ):
            raise RuntimeError(
                "Delivery plans or packing snapshots exist. Retain this migration when reverting the app."
            )
    op.drop_table("planned_delivery_items")
    op.drop_table("planned_deliveries")
    op.drop_table("delivery_plans")
    op.drop_constraint(op.f("ck_purchase_order_items_poi_packing_basis"), "purchase_order_items", type_="check")
    op.drop_constraint("uq_poi_id_order", "purchase_order_items", type_="unique")
    op.drop_column("purchase_order_items", "packing_policy")
    op.drop_column("purchase_order_items", "shipper_size_snapshot")
    op.drop_column("purchase_order_items", "planning_uom")
