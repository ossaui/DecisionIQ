"""Context-aware business validation distinguishing genuine errors from legitimate business events."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, field_validator
from .safe_pattern import compile_pattern

from decisioniq.validation.business_rules import BusinessRuleEngine
from decisioniq.validation.rule_contracts import BusinessRuleSet


ValidationDisposition = Literal[
    "confirmed_invalid",
    "legitimate_business_event",
    "suspicious",
    "ambiguous_review",
    "accepted_exception",
]


class RuleException(BaseModel):
    """Auditable rule exception approved for specific rule violations or matching predicates."""

    model_config = ConfigDict(extra="forbid")

    exception_id: str = Field(default_factory=lambda: f"exc_{uuid.uuid4().hex[:10]}")
    rule_id: str = Field(min_length=1)
    industry: str = "generic"
    scope: Literal["rule", "predicate", "row_positions"] = "predicate"
    predicate_column: str | None = None
    predicate_pattern: str | None = None
    row_positions: list[int] = Field(default_factory=list)
    disposition: ValidationDisposition = "accepted_exception"
    justification: str = Field(min_length=3)
    approved_by: str = "analyst"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    active: bool = True

    @field_validator("predicate_pattern")
    @classmethod
    def valid_pattern(cls, value):
        if value is not None:
            compile_pattern(value, True)
        return value


class ExceptionAuditEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    action: Literal["created", "revoked", "applied"]
    exception_id: str
    rule_id: str
    actor: str
    details: str


class RuleExceptionManager:
    """In-memory and serializable manager for rule exceptions and audit trail."""

    def __init__(self, exceptions: list[RuleException] | None = None):
        self.exceptions: list[RuleException] = list(exceptions or [])
        self.audit_trail: list[ExceptionAuditEntry] = []

    def add_exception(self, exception: RuleException, actor: str = "analyst") -> RuleException:
        self.exceptions.append(exception)
        self.audit_trail.append(
            ExceptionAuditEntry(
                action="created",
                exception_id=exception.exception_id,
                rule_id=exception.rule_id,
                actor=actor,
                details=f"Scope={exception.scope}; justification={exception.justification}",
            )
        )
        return exception

    def revoke_exception(self, exception_id: str, actor: str = "analyst") -> bool:
        for exc in self.exceptions:
            if exc.exception_id == exception_id and exc.active:
                exc.active = False
                self.audit_trail.append(
                    ExceptionAuditEntry(
                        action="revoked",
                        exception_id=exception_id,
                        rule_id=exc.rule_id,
                        actor=actor,
                        details="Exception revoked",
                    )
                )
                return True
        return False

    def match_mask(self, df: pd.DataFrame, rule_id: str, candidate_mask: np.ndarray) -> tuple[np.ndarray, list[str]]:
        """Return boolean mask of rows covered by active exceptions for rule_id."""
        covered = np.zeros(len(df), dtype=bool)
        matched_ids: list[str] = []
        for exc in self.exceptions:
            if not exc.active or exc.rule_id != rule_id:
                continue
            hit = np.zeros(len(df), dtype=bool)
            if exc.scope == "rule":
                hit = candidate_mask.copy()
            elif exc.scope == "row_positions" and exc.row_positions:
                valid_pos = [p for p in exc.row_positions if 0 <= p < len(df)]
                if valid_pos:
                    hit[valid_pos] = True
            elif exc.scope == "predicate" and exc.predicate_column in df.columns and exc.predicate_pattern:
                col_str = df[exc.predicate_column].fillna("").astype(str)
                regex = compile_pattern(exc.predicate_pattern, True)
                hit = col_str.map(lambda v: isinstance(v, str) and regex.search(v) is not None).to_numpy(dtype=bool, copy=True)
            hit = hit & candidate_mask
            if hit.any():
                covered |= hit
                matched_ids.append(exc.exception_id)
        return covered, matched_ids


class ContextualValidationEngine:
    """Context-aware business validation extending BusinessRuleEngine with disposition classification."""

    RETAIL_WRITEOFF_RE = re.compile(
        r"\b(?:damag\w*|broken|smashed|crushed|missing|lost|mia|wet|mouldy|moldy|rotten|faulty|"
        r"unsaleable|unsellable|write[\s\-]?off|written[\s\-]?off|donat\w*|charity|given away|"
        r"checked|counted|check|dotcom|adjustment|adjust|mixed|ebay|no stock|gone|discolour\w*)\b",
        re.IGNORECASE,
    )
    RETAIL_BAD_DEBT_RE = re.compile(r"\badjust\s+bad\s+debt\b|\bbad\s+debt\b", re.IGNORECASE)
    RETAIL_MANUAL_RE = re.compile(r"\bmanual\b", re.IGNORECASE)

    def __init__(
        self,
        rule_set: BusinessRuleSet,
        exception_manager: RuleExceptionManager | None = None,
    ):
        self.rule_set = rule_set
        self.base_engine = BusinessRuleEngine(rule_set)
        self.exception_manager = exception_manager or RuleExceptionManager()

    @staticmethod
    def _sample_rows(df: pd.DataFrame, mask: np.ndarray, limit: int = 15) -> list[dict[str, Any]]:
        positions = np.flatnonzero(mask)[:limit]
        if len(positions) == 0:
            return []
        subset = df.iloc[positions]
        records: list[dict[str, Any]] = []
        for pos, (_, row) in zip(positions, subset.iterrows()):
            clean_row: dict[str, Any] = {"_row_position": int(pos)}
            for k, v in row.items():
                if pd.isna(v):
                    clean_row[str(k)] = None
                elif isinstance(v, (np.integer, int)):
                    clean_row[str(k)] = int(v)
                elif isinstance(v, (np.floating, float)):
                    clean_row[str(k)] = float(v) if np.isfinite(v) else None
                else:
                    clean_row[str(k)] = str(v)
            records.append(clean_row)
        return records

    def _classify_retail_context(
        self,
        df: pd.DataFrame,
        rule_id: str,
        violation_mask: np.ndarray,
    ) -> list[dict[str, Any]]:
        """Classify retail rule violations with explicit domain evidence."""
        n = len(df)
        desc = df["Description"].fillna("").astype(str) if "Description" in df.columns else pd.Series([""] * n)
        invoice = df["Invoice"].fillna("").astype(str) if "Invoice" in df.columns else pd.Series([""] * n)
        stock_code = df["StockCode"].fillna("").astype(str) if "StockCode" in df.columns else pd.Series([""] * n)
        price = pd.to_numeric(df["Price"], errors="coerce") if "Price" in df.columns else pd.Series([np.nan] * n)
        cust_missing = df["Customer ID"].isna() if "Customer ID" in df.columns else pd.Series([False] * n)

        subgroups: list[dict[str, Any]] = []

        if rule_id == "RET001":
            manual_mask = violation_mask & (
                stock_code.str.upper().eq("M").to_numpy() | desc.str.contains(self.RETAIL_MANUAL_RE).to_numpy()
            )
            other_mask = violation_mask & ~manual_mask
            if manual_mask.any():
                subgroups.append(
                    {
                        "disposition": "suspicious",
                        "category": "manual_cancellation_positive_quantity",
                        "count": int(manual_mask.sum()),
                        "evidence": (
                            "Cancellation invoice ('C' prefix) carries StockCode 'M' / Description 'Manual' "
                            "with positive Quantity; likely a manual credit/fee adjustment requiring review."
                        ),
                        "recommended_action": "Review manual cancellation line before including in unit return counts.",
                        "sample_rows": self._sample_rows(df, manual_mask, 10),
                    }
                )
            if other_mask.any():
                subgroups.append(
                    {
                        "disposition": "confirmed_invalid",
                        "category": "cancellation_with_non_negative_quantity",
                        "count": int(other_mask.sum()),
                        "evidence": "Cancellation invoice ('C' prefix) has non-negative quantity without manual marker.",
                        "recommended_action": "Verify sign convention in source ERP export.",
                        "sample_rows": self._sample_rows(df, other_mask, 10),
                    }
                )
            return subgroups

        if rule_id == "RET002":
            # Negative quantity without 'C' invoice prefix
            zero_price = (price.fillna(0) == 0).to_numpy()
            no_cust = cust_missing.to_numpy()
            writeoff_text = desc.str.contains(self.RETAIL_WRITEOFF_RE).to_numpy()
            blank_or_unclear_desc = (desc.str.strip().isin(["", "?"]) | df.get("Description", pd.Series([None] * n)).isna()).to_numpy()

            documented_adj = violation_mask & zero_price & no_cust & writeoff_text
            unlabeled_adj = violation_mask & zero_price & no_cust & ~writeoff_text & blank_or_unclear_desc
            priced_or_cust = violation_mask & ~(documented_adj | unlabeled_adj)

            if documented_adj.any():
                subgroups.append(
                    {
                        "disposition": "legitimate_business_event",
                        "category": "documented_inventory_adjustment_or_writeoff",
                        "count": int(documented_adj.sum()),
                        "evidence": (
                            "Negative quantity with non-'C' invoice, Price=0.0, null Customer ID, and explicit "
                            "warehouse/damage/write-off description (e.g., damages, missing, lost, charity)."
                        ),
                        "recommended_action": (
                            "Exclude from customer return metrics or tag as inventory write-off; do not delete."
                        ),
                        "sample_rows": self._sample_rows(df, documented_adj, 10),
                    }
                )
            if unlabeled_adj.any():
                subgroups.append(
                    {
                        "disposition": "ambiguous_review",
                        "category": "unlabeled_zero_price_stock_adjustment",
                        "count": int(unlabeled_adj.sum()),
                        "evidence": (
                            "Negative quantity with non-'C' invoice, Price=0.0, null Customer ID, and missing or '?' "
                            "Description. Matches warehouse adjustment pattern structurally but lacks reason text."
                        ),
                        "recommended_action": "Flag for warehouse operations sign-off or register an accepted exception.",
                        "sample_rows": self._sample_rows(df, unlabeled_adj, 10),
                    }
                )
            if priced_or_cust.any():
                subgroups.append(
                    {
                        "disposition": "suspicious",
                        "category": "unmarked_negative_quantity_with_price_or_customer",
                        "count": int(priced_or_cust.sum()),
                        "evidence": (
                            "Negative quantity on non-cancellation invoice that also carries non-zero price or a "
                            "Customer ID without standard 'C' prefix."
                        ),
                        "recommended_action": "Audit against credit memo ledger for missing 'C' invoice prefix.",
                        "sample_rows": self._sample_rows(df, priced_or_cust, 10),
                    }
                )
            return subgroups

        return subgroups

    def _classify_retail_special_events(self, df: pd.DataFrame) -> list[dict[str, Any]]:
        """Detect contextual retail events beyond RET001/RET002 (bad debt, zero-price, missing customer ID)."""
        events: list[dict[str, Any]] = []
        n = len(df)
        if n == 0:
            return events

        desc = df["Description"].fillna("").astype(str) if "Description" in df.columns else pd.Series([""] * n)
        invoice = df["Invoice"].fillna("").astype(str) if "Invoice" in df.columns else pd.Series([""] * n)
        stock_code = df["StockCode"].fillna("").astype(str) if "StockCode" in df.columns else pd.Series([""] * n)

        if "Price" in df.columns:
            price = pd.to_numeric(df["Price"], errors="coerce")
            neg_price = (price < 0).fillna(False).to_numpy()
            if neg_price.any():
                bad_debt = neg_price & (
                    invoice.str.startswith("A").to_numpy()
                    | stock_code.str.upper().eq("B").to_numpy()
                    | desc.str.contains(self.RETAIL_BAD_DEBT_RE).to_numpy()
                )
                other_neg = neg_price & ~bad_debt
                if bad_debt.any():
                    events.append(
                        {
                            "event_type": "accounting_bad_debt_adjustment",
                            "disposition": "legitimate_business_event",
                            "affected_rows": int(bad_debt.sum()),
                            "evidence": "Negative Price with 'A'-prefixed Invoice, StockCode='B', and 'Adjust bad debt' description.",
                            "recommended_action": "Segregate accounting bad-debt entries from unit-price analytics.",
                            "sample_rows": self._sample_rows(df, bad_debt, 5),
                        }
                    )
                if other_neg.any():
                    events.append(
                        {
                            "event_type": "unexplained_negative_price",
                            "disposition": "confirmed_invalid",
                            "affected_rows": int(other_neg.sum()),
                            "evidence": "Negative unit price without accounting bad-debt markers.",
                            "recommended_action": "Investigate pricing feed corruption.",
                            "sample_rows": self._sample_rows(df, other_neg, 5),
                        }
                    )

            zero_price = (price == 0).fillna(False).to_numpy()
            if zero_price.any():
                qty = pd.to_numeric(df["Quantity"], errors="coerce").fillna(0).to_numpy() if "Quantity" in df.columns else np.zeros(n)
                pos_zero = zero_price & (qty > 0)
                if pos_zero.any():
                    events.append(
                        {
                            "event_type": "zero_price_positive_quantity",
                            "disposition": "ambiguous_review",
                            "affected_rows": int(pos_zero.sum()),
                            "evidence": "Positive-quantity line with Price=0.0 (could represent promotion, gift, sample, or missing price).",
                            "recommended_action": "Confirm promotional/sample flags before computing average selling price.",
                            "sample_rows": self._sample_rows(df, pos_zero, 5),
                        }
                    )

        if "Customer ID" in df.columns:
            missing_cust = df["Customer ID"].isna().to_numpy()
            if missing_cust.any():
                events.append(
                    {
                        "event_type": "missing_customer_identifier",
                        "disposition": "ambiguous_review",
                        "affected_rows": int(missing_cust.sum()),
                        "evidence": (
                            f"{int(missing_cust.sum()):,} rows ({missing_cust.mean() * 100:.2f}%) have null Customer ID "
                            "(mix of unregistered cash/guest checkouts and internal adjustments)."
                        ),
                        "recommended_action": "Exclude null Customer ID rows from customer-level RFM/churn modeling; retain for gross revenue.",
                        "sample_rows": self._sample_rows(df, missing_cust, 5),
                    }
                )

        return events

    def validate(self, df: pd.DataFrame, include_row_positions: bool = False) -> dict[str, Any]:
        """Run base rules and attach contextual classification, exceptions, and special events."""
        base_report = self.base_engine.validate(df, include_row_positions=True)
        working = df.reset_index(drop=True)

        disposition_totals: dict[str, int] = {
            "confirmed_invalid": 0,
            "legitimate_business_event": 0,
            "suspicious": 0,
            "ambiguous_review": 0,
            "accepted_exception": 0,
        }

        contextual_issues: list[dict[str, Any]] = []
        for issue in base_report.get("issues", []):
            rule_id = issue["rule_id"]
            positions = issue.get("row_positions", [])
            mask = np.zeros(len(working), dtype=bool)
            if positions:
                mask[positions] = True

            excepted_mask, matched_exc_ids = self.exception_manager.match_mask(working, rule_id, mask)
            remaining_mask = mask & ~excepted_mask

            subgroups: list[dict[str, Any]] = []
            if excepted_mask.any():
                exc_count = int(excepted_mask.sum())
                disposition_totals["accepted_exception"] += exc_count
                subgroups.append(
                    {
                        "disposition": "accepted_exception",
                        "category": "registered_rule_exception",
                        "count": exc_count,
                        "exception_ids": matched_exc_ids,
                        "evidence": f"Covered by active rule exception(s): {', '.join(matched_exc_ids)}.",
                        "recommended_action": "Periodically audit exception validity.",
                        "sample_rows": self._sample_rows(working, excepted_mask, 5),
                    }
                )

            if remaining_mask.any():
                if self.rule_set.industry == "retail":
                    retail_groups = self._classify_retail_context(working, rule_id, remaining_mask)
                    if retail_groups:
                        for grp in retail_groups:
                            disposition_totals[grp["disposition"]] += grp["count"]
                        subgroups.extend(retail_groups)
                    else:
                        cnt = int(remaining_mask.sum())
                        disposition_totals["suspicious"] += cnt
                        subgroups.append(
                            {
                                "disposition": "suspicious",
                                "category": "rule_violation",
                                "count": cnt,
                                "evidence": issue.get("description") or issue["name"],
                                "recommended_action": "Review flagged rows.",
                                "sample_rows": self._sample_rows(working, remaining_mask, 10),
                            }
                        )
                else:
                    cnt = int(remaining_mask.sum())
                    disp: ValidationDisposition = "confirmed_invalid" if issue["severity"] == "critical" else "suspicious"
                    disposition_totals[disp] += cnt
                    subgroups.append(
                        {
                            "disposition": disp,
                            "category": "rule_violation",
                            "count": cnt,
                            "evidence": issue.get("business_impact") or issue.get("description") or issue["name"],
                            "recommended_action": "Inspect flagged records before remediation.",
                            "sample_rows": self._sample_rows(working, remaining_mask, 10),
                        }
                    )

            enriched = dict(issue)
            if not include_row_positions:
                enriched.pop("row_positions", None)
            enriched["excepted_rows"] = int(excepted_mask.sum())
            enriched["unexcepted_rows"] = int(remaining_mask.sum())
            enriched["subgroups"] = subgroups
            contextual_issues.append(enriched)

        if not include_row_positions:
            base_report.pop("affected_row_positions", None)

        special_events = self._classify_retail_special_events(working) if self.rule_set.industry == "retail" else []

        base_report["issues"] = contextual_issues
        base_report["disposition_summary"] = disposition_totals
        base_report["contextual_events"] = special_events
        base_report["exceptions"] = [e.model_dump() for e in self.exception_manager.exceptions]
        base_report["audit_trail"] = [a.model_dump() for a in self.exception_manager.audit_trail]
        base_report["interpretation"] = (
            "Contextual validation classifies rule violations into confirmed errors, legitimate business events, "
            "suspicious anomalies, ambiguous records requiring review, and accepted exceptions. Original rows are never modified."
        )
        return base_report
