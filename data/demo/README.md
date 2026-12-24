# Supermarket Transactions demo

The packaged `retail_supermarket.parquet` contains all 50,783 records from the maintainer-supplied `supermarket_transactions.xlsx` workbook. It has 11 meaningful columns; the unnamed spreadsheet index was removed. The rows are sorted by their original timestamps (2019-06-16 to 2022-06-15); no rows or transaction values were sampled or fabricated.

Transaction IDs, customer IDs, product IDs and store labels are replaced with consistent surrogate identifiers. Quantities, recorded prices/amounts, timestamps, product names, payment methods and customer categories remain as supplied. The currency is unspecified. No observed cost or cancellation flag is present, so the demo cannot establish actual profit or return rates. Parquet is used for faster ingestion and a smaller packaged file without dropping records.

This dataset is a demonstration input, not a statement about an identified store or customer. The original Excel workbook and the identifier mapping are not committed.
