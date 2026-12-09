"""Semantic column intelligence engine with confidence scoring, evidence, and override support."""

from __future__ import annotations

import re
from typing import Any

import numpy as np
import pandas as pd


SEMANTIC_TYPES = [
    "primary_identifier",
    "foreign_key",
    "customer_identifier",
    "product_identifier",
    "transaction_identifier",
    "datetime",
    "monetary",
    "quantity",
    "numeric_measure",
    "ordinal",
    "categorical",
    "boolean",
    "geographic",
    "sensitive_information",
    "potential_target",
    "free_text",
    "constant",
]


class SemanticClassifier:
    """Infer column semantic roles with explicit confidence, supporting evidence, and alternatives."""

    EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    PHONE_RE = re.compile(r"^\+?[\d\-\s\(\)]{7,18}$")
    DATE_NAME_HINTS = ("date", "time", "timestamp", "created", "updated", "month", "year", "day", "period", "dt")
    MONEY_NAME_HINTS = ("price", "cost", "revenue", "amount", "balance", "salary", "income", "fee", "discount", "total", "sales", "spend", "profit", "margin", "value", "usd", "eur", "gbp")
    QTY_NAME_HINTS = ("qty", "quantity", "units", "count", "volume", "num_", "number_of", "items", "stock", "wear")
    GEO_NAME_HINTS = ("country", "city", "state", "region", "zip", "postal", "lat", "lon", "lng", "address", "location", "territory", "market")
    PII_NAME_HINTS = ("email", "phone", "mobile", "ssn", "passport", "dob", "birth", "name", "first_name", "last_name", "address", "ip_address", "credit_card", "iban", "tax_id")
    TARGET_NAME_HINTS = ("target", "label", "churn", "default", "fraud", "failure", "outcome", "converted", "subscribed", "y", "class", "status")
    CUST_NAME_HINTS = ("customer", "client", "user_id", "member", "account", "subscriber", "buyer", "patient")
    PROD_NAME_HINTS = ("product", "sku", "stockcode", "stock_code", "item_id", "asin", "part", "material")
    TXN_NAME_HINTS = ("invoice", "order_id", "transaction", "txn", "receipt", "ticket", "udi")
    ORDINAL_VALUES = [
        {"low", "medium", "high"},
        {"l", "m", "h"},
        {"small", "medium", "large"},
        {"poor", "fair", "good", "excellent"},
        {"primary", "secondary", "tertiary"},
        {"bronze", "silver", "gold", "platinum"},
    ]

    def __init__(self, overrides: dict[str, str] | None = None):
        self.overrides = overrides or {}

    @staticmethod
    def _norm(name: str) -> str:
        return re.sub(r"[\s\-\[\]\(\)]+", "_", name.strip().lower())

    @staticmethod
    def _has_any(text: str, hints: tuple[str, ...]) -> bool:
        return any(hint in text for hint in hints)

    def classify_column(self, df: pd.DataFrame, column: str) -> dict[str, Any]:
        """Classify a single column and return inferred semantic type, confidence, evidence, and alternatives."""
        series = df[column]
        n_rows = len(series)
        non_null = series.dropna()
        n_non_null = len(non_null)
        n_unique = int(non_null.nunique()) if n_non_null else 0
        uniqueness_ratio = (n_unique / n_non_null) if n_non_null else 0.0
        missing_pct = round((1.0 - n_non_null / n_rows) * 100, 4) if n_rows else 0.0
        norm_name = self._norm(str(column))

        candidates: list[tuple[str, float, list[str]]] = []

        if n_non_null == 0:
            candidates.append(("constant", 0.95, ["Column contains only null values."]))
        elif n_unique <= 1:
            candidates.append(("constant", 0.96, [f"Only {n_unique} distinct non-null value present."]))

        # 1. Datetime checks
        is_dt = pd.api.types.is_datetime64_any_dtype(series)
        if is_dt:
            candidates.append(("datetime", 0.98, ["Physical dtype is datetime64."]))
        elif pd.api.types.is_object_dtype(series) or pd.api.types.is_string_dtype(series):
            sample = non_null.astype(str).head(250)
            # Avoid parsing pure numeric strings as dates unless name hints at date
            non_digit_sample = sample[~sample.str.fullmatch(r"-?\d+(\.\d+)?", na=False)]
            if len(non_digit_sample) >= min(5, len(sample)):
                parsed = pd.to_datetime(non_digit_sample, errors="coerce", format="mixed", utc=True)
                parse_rate = float(parsed.notna().mean()) if len(non_digit_sample) else 0.0
                if parse_rate >= 0.85:
                    conf = 0.92 if self._has_any(norm_name, self.DATE_NAME_HINTS) else 0.78
                    candidates.append(
                        ("datetime", conf, [f"{parse_rate * 100:.1f}% of sampled strings parse as valid timestamps."])
                    )

        # 2. Boolean check
        if pd.api.types.is_bool_dtype(series):
            candidates.append(("boolean", 0.97, ["Physical dtype is boolean."]))
        elif n_unique == 2:
            lowered = {str(v).strip().lower() for v in non_null.unique()}
            bool_sets = [{"0", "1"}, {"0.0", "1.0"}, {"true", "false"}, {"yes", "no"}, {"y", "n"}, {"t", "f"}]
            if lowered in bool_sets:
                if self._has_any(norm_name, self.TARGET_NAME_HINTS):
                    candidates.append(("potential_target", 0.86, [f"Binary values {sorted(lowered)} and target-like name '{column}'."]))
                    candidates.append(("boolean", 0.72, [f"Binary domain {sorted(lowered)}."]))
                else:
                    candidates.append(("boolean", 0.88, [f"Binary domain {sorted(lowered)}."]))

        # 3. Sensitive / PII checks
        if self._has_any(norm_name, self.PII_NAME_HINTS):
            candidates.append(("sensitive_information", 0.84, [f"Column name '{column}' matches PII/sensitive naming pattern."]))
        elif (pd.api.types.is_object_dtype(series) or pd.api.types.is_string_dtype(series)) and n_non_null > 0:
            sample = non_null.astype(str).head(150)
            email_rate = float(sample.str.match(self.EMAIL_RE, na=False).mean())
            if email_rate >= 0.7:
                candidates.append(("sensitive_information", 0.93, [f"{email_rate * 100:.1f}% of sampled values match email format."]))

        # 4. Identifier checks (Customer, Product, Transaction, Primary ID, Foreign Key)
        id_like_name = norm_name == "id" or norm_name.endswith("_id") or norm_name.endswith("id") or "code" in norm_name or "key" in norm_name
        if self._has_any(norm_name, self.CUST_NAME_HINTS):
            conf = 0.91 if id_like_name or uniqueness_ratio > 0.05 else 0.74
            candidates.append(("customer_identifier", conf, [f"Name '{column}' indicates customer entity ({n_unique:,} unique values)."]))
        if self._has_any(norm_name, self.PROD_NAME_HINTS):
            candidates.append(("product_identifier", 0.89, [f"Name '{column}' indicates product/SKU identifier ({n_unique:,} unique values)."]))
        if self._has_any(norm_name, self.TXN_NAME_HINTS):
            candidates.append(("transaction_identifier", 0.88, [f"Name '{column}' indicates transaction/invoice identifier ({n_unique:,} unique values)."]))

        if n_rows > 1 and n_non_null == n_rows and uniqueness_ratio == 1.0:
            if pd.api.types.is_integer_dtype(series) or pd.api.types.is_string_dtype(series) or pd.api.types.is_object_dtype(series):
                conf = 0.93 if id_like_name else 0.76
                candidates.append(("primary_identifier", conf, ["100% unique and non-null across all rows."]))
        elif id_like_name and 0.05 < uniqueness_ratio < 1.0:
            candidates.append(("foreign_key", 0.71, [f"Identifier-style column with {uniqueness_ratio * 100:.1f}% uniqueness (many-to-one key candidate)."]))

        # 5. Geographic checks
        if self._has_any(norm_name, self.GEO_NAME_HINTS):
            candidates.append(("geographic", 0.88, [f"Name '{column}' indicates geographic attribute ({n_unique:,} distinct locations)."]))

        # 6. Potential target checks
        if self._has_any(norm_name, self.TARGET_NAME_HINTS) and n_unique >= 2:
            if n_unique <= 15 or pd.api.types.is_numeric_dtype(series):
                candidates.append(("potential_target", 0.82, [f"Name '{column}' matches common prediction target naming with {n_unique} unique values."]))

        # 7. Numeric sub-classification
        is_numeric = pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series)
        if is_numeric and n_unique > 1:
            if self._has_any(norm_name, self.MONEY_NAME_HINTS):
                candidates.append(("monetary", 0.87, [f"Numeric column whose name '{column}' indicates currency/financial value."]))
            if self._has_any(norm_name, self.QTY_NAME_HINTS):
                candidates.append(("quantity", 0.85, [f"Numeric column whose name '{column}' indicates unit count or quantity."]))
            if n_unique <= 10 and pd.api.types.is_integer_dtype(series):
                candidates.append(("ordinal", 0.62, [f"Low-cardinality integer ({n_unique} distinct values) may represent an ordinal scale or discrete code."]))
            candidates.append(("numeric_measure", 0.78, [f"Continuous/numeric distribution ({n_unique:,} distinct values)."]))

        # 8. Categorical / Ordinal / Free Text
        if not is_numeric and not is_dt and not pd.api.types.is_bool_dtype(series) and n_unique > 1:
            lowered_unique = {str(v).strip().lower() for v in non_null.unique()[:50]}
            if any(lowered_unique.issubset(ord_set) or len(lowered_unique & ord_set) >= 3 for ord_set in self.ORDINAL_VALUES):
                candidates.append(("ordinal", 0.84, ["Values match known ordered rating/tier vocabulary."]))

            avg_len = float(non_null.astype(str).head(500).str.len().mean())
            if n_unique <= 50 or uniqueness_ratio <= 0.15:
                candidates.append(("categorical", 0.82, [f"Discrete categories ({n_unique:,} distinct values, {uniqueness_ratio * 100:.2f}% uniqueness)."]))
            elif avg_len >= 25 or (uniqueness_ratio > 0.5 and avg_len >= 12):
                candidates.append(("free_text", 0.76, [f"High-cardinality text (avg length {avg_len:.1f} chars, {uniqueness_ratio * 100:.1f}% unique)."]))
            else:
                candidates.append(("categorical", 0.64, [f"High-cardinality label ({n_unique:,} distinct values)."]))

        if not candidates:
            candidates.append(("categorical", 0.50, ["Fallback classification based on physical dtype."]))

        # Deduplicate keeping highest score per semantic type
        best_by_type: dict[str, tuple[float, list[str]]] = {}
        for sem_type, conf, ev in candidates:
            if sem_type not in best_by_type or conf > best_by_type[sem_type][0]:
                best_by_type[sem_type] = (conf, ev)

        ranked = sorted(best_by_type.items(), key=lambda item: item[1][0], reverse=True)
        inferred_type, (top_conf, top_ev) = ranked[0]
        alternatives = [
            {"semantic_type": st, "confidence": round(c, 3), "evidence": ev}
            for st, (c, ev) in ranked[1:4]
        ]

        override = self.overrides.get(str(column))
        effective_type = override or inferred_type

        return {
            "column_name": str(column),
            "physical_dtype": str(series.dtype),
            "inferred_semantic_type": inferred_type,
            "effective_semantic_type": effective_type,
            "user_override": override,
            "confidence": round(float(top_conf), 3),
            "uncertain": top_conf < 0.75,
            "evidence": top_ev,
            "alternatives": alternatives,
            "missing_percentage": missing_pct,
            "unique_count": n_unique,
            "uniqueness_ratio": round(uniqueness_ratio, 4),
        }

    def classify(self, df: pd.DataFrame) -> dict[str, Any]:
        """Classify all columns in a DataFrame and summarize inferred roles."""
        if df.empty:
            raise ValueError("Cannot classify an empty dataset.")
        if not df.columns.is_unique:
            raise ValueError("Duplicate column names detected.")

        columns = [self.classify_column(df, str(col)) for col in df.columns]
        role_counts: dict[str, int] = {}
        for col in columns:
            role = col["effective_semantic_type"]
            role_counts[role] = role_counts.get(role, 0) + 1

        return {
            "column_count": len(columns),
            "uncertain_columns": [c["column_name"] for c in columns if c["uncertain"]],
            "potential_targets": [
                c["column_name"]
                for c in columns
                if c["effective_semantic_type"] == "potential_target"
                or any(alt["semantic_type"] == "potential_target" for alt in c["alternatives"])
            ],
            "sensitive_columns": [
                c["column_name"] for c in columns if c["effective_semantic_type"] == "sensitive_information"
            ],
            "role_summary": role_counts,
            "columns": columns,
            "interpretation": (
                "Semantic roles are probabilistic inferences based on column names, physical types, and value "
                "distributions. Review uncertain classifications and apply user overrides before governance enforcement."
            ),
        }

    @staticmethod
    def infer_dataset_relationships(datasets: dict[str, pd.DataFrame]) -> list[dict[str, Any]]:
        """Identify candidate join / foreign-key links across multiple loaded datasets."""
        links: list[dict[str, Any]] = []
        names = list(datasets.keys())
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                ds_a, ds_b = names[i], names[j]
                df_a, df_b = datasets[ds_a], datasets[ds_b]
                shared = set(map(str, df_a.columns)) & set(map(str, df_b.columns))
                for col in sorted(shared):
                    vals_a = set(df_a[col].dropna().astype(str).head(5000))
                    vals_b = set(df_b[col].dropna().astype(str).head(5000))
                    if not vals_a or not vals_b:
                        continue
                    overlap = len(vals_a & vals_b) / min(len(vals_a), len(vals_b))
                    if overlap >= 0.25:
                        links.append(
                            {
                                "left_dataset": ds_a,
                                "right_dataset": ds_b,
                                "column": col,
                                "sample_overlap_ratio": round(overlap, 4),
                                "relationship_type": "candidate_foreign_key",
                            }
                        )
        return links
