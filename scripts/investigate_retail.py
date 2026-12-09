from decisioniq.ingestion import DataLoader

from decisioniq.utils.config import (
    PROJECT_ROOT,
    load_industry_config
)

config = load_industry_config("retail")

df, metadata = DataLoader(config).load(
    PROJECT_ROOT
    / "data/external/retail/online_retail_II.xlsx"
)

invoice = df["Invoice"].astype("string")

cancelled = invoice.str.startswith(
    "C", na=False
)

quantity = df["Quantity"]

ret001 = (
    cancelled
    & quantity.notna()
    & (quantity >= 0)
)

ret002 = (
    invoice.notna()
    & ~cancelled
    & (quantity < 0)
)

print("\nRET001 VIOLATIONS:", ret001.sum())

print(
    df.loc[ret001].head(20).to_string(index=False)
)

print("\nRET002 VIOLATIONS:", ret002.sum())

print(
    df.loc[ret002].head(20).to_string(index=False)
)

print("\nCOMMON DESCRIPTIONS IN RET002")

print(
    df.loc[ret002, "Description"]
    .value_counts(dropna=False)
    .head(25)
)

print("\nNEGATIVE PRICE RECORDS")

print(
    df.loc[df["Price"] < 0]
    .to_string(index=False)
)

print(
    "\nTotal unique affected records:",
    (ret001 | ret002).sum()
)