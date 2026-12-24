"""Recognize the supermarket transaction schema without changing legacy retail rules."""

SUPERMARKET_COLUMNS = frozenset({
    "id", "timestamp", "quantity", "product_id", "product_name", "unit_price",
    "total_amount", "store", "payment_method", "customer_id", "customer_type",
})


def is_supermarket_schema(df) -> bool:
    return SUPERMARKET_COLUMNS.issubset(df.columns)
