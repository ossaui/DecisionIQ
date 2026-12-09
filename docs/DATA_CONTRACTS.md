# DecisionIQ — Data Contracts & Contextual Validation

## Contract Schema

Contracts are validated by Pydantic v2 (`DatasetContract` and `ColumnContract` in `src/decisioniq/validation/contracts.py`) and stored either as YAML in `configs/contracts/*.yaml` or edited visually via the UI Data Contract Builder (persisted in SQLite `workspace_artifacts`).

Supported column constraints:
- `dtype`: `integer`, `float`, `numeric`, `string`, `datetime`, `boolean`, `category`
- `required`, `nullable`, `unique`, `allow_blank`, `allow_numeric_strings` (accepts Excel-parsed integer IDs in mixed alphanumeric string columns like `Invoice` and `StockCode` by default unless disabled)
- `minimum`, `maximum`, `allowed_values`, `pattern` (full regex), `date_format`, `severity` (`critical` | `high` | `medium` | `low`)

## Contextual Business Rules & Retail Investigation

`BusinessRuleEngine` (`src/decisioniq/validation/business_rules.py`) evaluates `when` -> `assert` rules using three-valued logic (`True`, `False`, `pd.NA`), never treating unknown conditions as passes.

`ContextualValidationEngine` (`src/decisioniq/validation/contextual_rules.py`) prevents blind record deletion by classifying rule violations into five dispositions:
1. `confirmed_invalid`
2. `legitimate_business_event`
3. `suspicious`
4. `ambiguous_review`
5. `accepted_exception`

### Verified Retail Case Findings (`online_retail_II.xlsx`, 525,461 rows)
- **Mixed String/Integer IDs (Fixed):** `openpyxl` parses numeric invoices (`489434`) and numeric stock codes (`85048`) as integers inside `object` columns alongside `'C489449'` and `'85048A'`. Fixing `SchemaValidator` for `allow_numeric_strings=True` eliminated 99.58% false-positive schema failures while preserving strict mode when explicitly configured.
- **`RET001` (1 record):** `Invoice=C496350`, `StockCode=M`, `Description=Manual`, `Quantity=1`, `Price=373.57` -> classified as `suspicious` (`manual_cancellation_positive_quantity`).
- **`RET002` (2,121 records):** Non-`C` invoices with `Quantity < 0`, nearly all `Price=0.0` and `Customer ID=Null`, with descriptions like `damages`, `missing`, `lost`, `smashed`, `given away`, `Donated to The Food Chain charity`, or `?`/null -> split transparently between `legitimate_business_event` (documented warehouse adjustments/write-offs) and `ambiguous_review` (unlabeled null/`?` adjustments).
- **Negative Prices (3 records):** `Invoice=A506401`, `A516228`, `A528059`, `StockCode=B`, `Description=Adjust bad debt` -> classified as `legitimate_business_event` (`accounting_bad_debt_adjustment`).
- **Exceptions & Audit Trail:** Analysts can register predicate/rule/row exceptions via `RuleExceptionManager` with justification, actor, and timestamp.
