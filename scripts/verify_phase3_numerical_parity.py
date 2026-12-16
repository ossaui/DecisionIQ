"""Phase 3 numerical parity check.

Compares existing engine responses from the live FastAPI server with the
additive canonical analytical contract and the extended inspect metadata.
No metric is recomputed here; the script checks that engines and exports agree.

Usage:
    .venv/Scripts/python.exe scripts/verify_phase3_numerical_parity.py
    .venv/Scripts/python.exe scripts/verify_phase3_numerical_parity.py --base-url http://127.0.0.1:8000 --dataset ds_fa990c7233
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any


def get_json(base_url: str, path: str, timeout: float = 120.0) -> Any:
    url = base_url.rstrip("/") + path
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def close(a: Any, b: Any, tol: float = 1e-9) -> bool:
    if a is None and b is None:
        return True
    if a is None or b is None:
        return False
    try:
        fa, fb = float(a), float(b)
    except (TypeError, ValueError):
        return a == b
    if not math.isfinite(fa) or not math.isfinite(fb):
        return False
    return math.isclose(fa, fb, rel_tol=tol, abs_tol=tol)


class Report:
    def __init__(self) -> None:
        self.checks: list[dict[str, Any]] = []

    def add(self, name: str, passed: bool, detail: dict[str, Any]) -> None:
        self.checks.append({"check": name, "passed": bool(passed), **detail})

    def summary(self) -> dict[str, Any]:
        return {
            "checks": self.checks,
            "total": len(self.checks),
            "passed": sum(1 for c in self.checks if c["passed"]),
            "failed": sum(1 for c in self.checks if not c["passed"]),
        }


def canonical_rows(base_url: str, dataset_id: str, entity: str) -> list[dict[str, Any]]:
    table = get_json(base_url, f"/api/v1/datasets/{dataset_id}/analytics/entities/{entity}")
    return table.get("records", [])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--dataset", default="ds_fa990c7233")
    parser.add_argument("--out", default="reports/benchmarks/phase3-numerical-parity.json")
    args = parser.parse_args()

    base = args.base_url
    ds_id = args.dataset
    report = Report()

    dataset = get_json(base, f"/api/v1/datasets/{ds_id}")
    profiling = get_json(base, f"/api/v1/datasets/{ds_id}/profiling")
    relationships = get_json(base, f"/api/v1/datasets/{ds_id}/relationships")
    quality = get_json(base, f"/api/v1/datasets/{ds_id}/quality")
    validation = get_json(base, f"/api/v1/datasets/{ds_id}/validation")
    trust = get_json(base, f"/api/v1/datasets/{ds_id}/decision/trust")

    # 1. Dataset profile canonical rows vs stored metadata.
    profile_rows = {row["metric_id"]: row for row in canonical_rows(base, ds_id, "dataset_profile")}
    report.add(
        "dataset_profile.row_count",
        close(profile_rows.get("row_count", {}).get("metric_value"), dataset.get("row_count"), 0),
        {"engine": dataset.get("row_count"), "canonical": profile_rows.get("row_count", {}).get("metric_value")},
    )
    report.add(
        "dataset_profile.column_count",
        close(profile_rows.get("column_count", {}).get("metric_value"), dataset.get("column_count"), 0),
        {"engine": dataset.get("column_count"), "canonical": profile_rows.get("column_count", {}).get("metric_value")},
    )

    # 2. Correlation coefficients and p-values: relationships engine vs canonical correlations.
    canonical_corr = canonical_rows(base, ds_id, "correlations")
    canonical_lookup: dict[tuple[str, str, str], dict[str, Any]] = {}
    for row in canonical_corr:
        dims = row.get("dimension_values") or {}
        if row.get("metric_id") == "correlation_coefficient":
            canonical_lookup[(str(dims.get("column_a")), str(dims.get("column_b")), str(dims.get("method")))] = row
    engine_pairs = [
        row
        for row in (relationships.get("base_relationships") or {}).get("numeric_relationships", [])
        if row.get("method") == "pearson"
    ]
    corr_mismatches: list[dict[str, Any]] = []
    max_abs_diff = 0.0
    for pair in engine_pairs:
        key = (str(pair.get("column_a")), str(pair.get("column_b")), "pearson")
        match = canonical_lookup.get(key)
        if not match:
            corr_mismatches.append({"pair": key, "reason": "missing canonical row"})
            continue
        coef_diff = abs(float(pair.get("coefficient") or 0) - float(match.get("metric_value") or 0))
        max_abs_diff = max(max_abs_diff, coef_diff)
        if not (
            close(pair.get("coefficient"), match.get("metric_value"), 1e-9)
            and close(pair.get("p_value"), match.get("p_value"), 1e-9)
            and close(pair.get("adjusted_p_value"), match.get("adjusted_p_value"), 1e-9)
            and pair.get("statistically_significant") == match.get("statistically_significant")
            and close(pair.get("observations"), match.get("sample_size"), 0)
        ):
            corr_mismatches.append({"pair": key, "reason": "value mismatch"})
    report.add(
        "correlations.pearson_exact_parity",
        len(engine_pairs) > 0 and len(corr_mismatches) == 0,
        {"engine_pairs": len(engine_pairs), "canonical_pairs": len(canonical_lookup), "mismatches": corr_mismatches[:5], "max_abs_coefficient_diff": max_abs_diff},
    )

    # 3. Descriptive statistics: profiling engine vs canonical column_statistics.
    stat_cols = ((profiling.get("modules") or {}).get("statistical") or {}).get("result", {}).get("columns") or []
    canonical_stats: dict[tuple[str, str], float] = {}
    for row in canonical_rows(base, ds_id, "column_statistics"):
        dims = row.get("dimension_values") or {}
        if dims.get("column") and row.get("metric_id"):
            canonical_stats[(str(dims["column"]), str(row["metric_id"]))] = row.get("metric_value")
    stat_checked = 0
    stat_mismatches: list[dict[str, Any]] = []
    for col in stat_cols:
        if col.get("status") != "profiled":
            continue
        name = str(col.get("column_name"))
        comparisons = [
            ("mean", (col.get("central_tendency") or {}).get("mean")),
            ("median", (col.get("central_tendency") or {}).get("median")),
            ("standard_deviation", (col.get("dispersion") or {}).get("standard_deviation")),
            ("iqr", (col.get("dispersion") or {}).get("iqr")),
            ("minimum", (col.get("position") or {}).get("minimum")),
            ("maximum", (col.get("position") or {}).get("maximum")),
        ]
        for metric, engine_value in comparisons:
            if (name, metric) not in canonical_stats:
                stat_mismatches.append({"column": name, "metric": metric, "reason": "missing"})
                continue
            stat_checked += 1
            if not close(engine_value, canonical_stats[(name, metric)], 1e-9):
                stat_mismatches.append({"column": name, "metric": metric, "engine": engine_value, "canonical": canonical_stats[(name, metric)]})
    report.add(
        "column_statistics.descriptive_exact_parity",
        stat_checked > 0 and len(stat_mismatches) == 0,
        {"compared_values": stat_checked, "mismatches": stat_mismatches[:5]},
    )

    # 4. Missing-value summary.
    missing_engine = ((profiling.get("modules") or {}).get("missing_values") or {}).get("result") or {}
    canonical_missing = {row["metric_id"]: row for row in canonical_rows(base, ds_id, "missing_values")}
    eng_summary = missing_engine.get("summary") or {}
    missing_ok = all(
        close(eng_summary.get(key), canonical_missing.get(key, {}).get("metric_value"), 1e-9)
        for key in ("missing_cells", "missing_percentage", "completeness_percentage", "complete_rows")
    )
    report.add(
        "missing_values.summary_parity",
        missing_ok,
        {"engine": {k: eng_summary.get(k) for k in ("missing_cells", "missing_percentage", "completeness_percentage", "complete_rows")},
         "canonical": {k: canonical_missing.get(k, {}).get("metric_value") for k in ("missing_cells", "missing_percentage", "completeness_percentage", "complete_rows")}},
    )

    # 5. Quality dimensions.
    canonical_quality = canonical_rows(base, ds_id, "quality_dimensions")
    quality_overall = next((r["metric_value"] for r in canonical_quality if r["metric_id"] == "overall_measured_quality_score"), None)
    dim_scores = {str((r.get("dimension_values") or {}).get("dimension")): r.get("metric_value") for r in canonical_quality if r["metric_id"] == "quality_dimension_score"}
    quality_ok = close(quality.get("overall_measured_quality_score"), quality_overall) and all(
        close(d.get("score"), dim_scores.get(str(d.get("dimension")))) for d in quality.get("dimensions") or []
    )
    report.add(
        "quality_dimensions.score_parity",
        quality_ok,
        {"overall_engine": quality.get("overall_measured_quality_score"), "overall_canonical": quality_overall, "dimensions_compared": len(quality.get("dimensions") or [])},
    )

    # 6. Validation summary parity.
    canonical_val = {row["metric_id"]: row.get("metric_value") for row in canonical_rows(base, ds_id, "validation_findings")}
    report.add(
        "validation_findings.affected_rows_parity",
        close((validation.get("schema") or {}).get("summary", {}).get("affected_rows"), canonical_val.get("schema_affected_rows"))
        and close((validation.get("constraints") or {}).get("summary", {}).get("affected_rows"), canonical_val.get("constraint_affected_rows"))
        and close((validation.get("business_rules") or {}).get("summary", {}).get("affected_rows"), canonical_val.get("business_rule_affected_rows")),
        {
            "schema_engine": (validation.get("schema") or {}).get("summary", {}).get("affected_rows"),
            "schema_canonical": canonical_val.get("schema_affected_rows"),
            "constraints_engine": (validation.get("constraints") or {}).get("summary", {}).get("affected_rows"),
            "constraints_canonical": canonical_val.get("constraint_affected_rows"),
            "business_engine": (validation.get("business_rules") or {}).get("summary", {}).get("affected_rows"),
            "business_canonical": canonical_val.get("business_rule_affected_rows"),
        },
    )

    # 7. Trust perturbation parity.
    canonical_trust = canonical_rows(base, ds_id, "decision_trust")
    trust_perturb = [r for r in canonical_trust if r["metric_id"] == "perturbation_metric_shift"]
    trust_mismatches = []
    for test in trust.get("perturbation_tests") or []:
        match = next((r for r in trust_perturb if (r.get("dimension_values") or {}).get("perturbation") == test.get("perturbation")), None)
        if not match or not close(test.get("metric_shift_pct"), match.get("metric_value")):
            trust_mismatches.append(test.get("perturbation"))
    report.add(
        "decision_trust.perturbation_parity",
        len(trust_perturb) == len(trust.get("perturbation_tests") or []) and len(trust_mismatches) == 0,
        {"engine_tests": len(trust.get("perturbation_tests") or []), "canonical_rows": len(trust_perturb), "mismatches": trust_mismatches},
    )

    # 8. Inspect histogram metadata vs legacy distribution shape.
    struct_cols = ((profiling.get("modules") or {}).get("structural") or {}).get("result", {}).get("columns") or []
    numeric_col = next((c["column_name"] for c in struct_cols if c.get("detected_type") in ("integer", "float")), None)
    categorical_col = next((c["column_name"] for c in struct_cols if c.get("detected_type") not in ("integer", "float")), None)
    inspect_checks: dict[str, Any] = {}
    for kind, col in (("numeric", numeric_col), ("categorical", categorical_col)):
        if not col:
            continue
        insp = get_json(base, f"/api/v1/datasets/{ds_id}/columns/{urllib.parse.quote(col)}/inspect")
        distribution = insp.get("distribution") or []
        bins = insp.get("distribution_bins") or []
        metadata = insp.get("distribution_metadata") or {}
        same_counts = [b.get("count") for b in distribution] == [b.get("count") for b in bins]
        if kind == "numeric":
            sums_ok = sum(b.get("count", 0) for b in bins) == metadata.get("observations")
            edges_ok = len(metadata.get("bin_edges") or []) == len(bins) + 1
            inspect_checks[kind] = {"column": col, "bins": len(bins), "observations": metadata.get("observations"), "count_sum": sum(b.get("count", 0) for b in bins), "legacy_counts_match": same_counts, "edges_match": edges_ok}
            report.add("inspect.numeric_histogram_metadata", bool(same_counts and sums_ok and edges_ok), inspect_checks[kind])
        else:
            truncated_consistent = (metadata.get("other_count") or 0) + sum(b.get("count", 0) for b in bins) + (insp.get("missing_count") or 0) == insp.get("row_count")
            inspect_checks[kind] = {"column": col, "categories_shown": len(bins), "other_count": metadata.get("other_count"), "legacy_counts_match": same_counts, "category_partition_consistent": truncated_consistent}
            report.add("inspect.categorical_metadata", bool(same_counts and (metadata.get("kind") != "categorical" or truncated_consistent)), inspect_checks[kind])

    # 9. Decision artifacts, if present.
    sens_rows = canonical_rows(base, ds_id, "decision_sensitivity")
    allocation_rows = canonical_rows(base, ds_id, "decision_allocation")
    if sens_rows:
        swings = [r.get("metric_value") for r in sens_rows if r["metric_id"] == "sensitivity_swing"]
        report.add("decision_sensitivity.available", len(swings) > 0, {"swing_rows": len(swings), "max_swing": max(swings) if swings else None})
    if allocation_rows:
        budgets = [r.get("metric_value") for r in allocation_rows if r["metric_id"] == "recommended_budget"]
        report.add("decision_allocation.available", len(budgets) > 0, {"segment_rows": len(budgets), "total_recommended_budget": sum(b for b in budgets if isinstance(b, (int, float)))})

    summary = report.summary()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"dataset_id": ds_id, **summary}, indent=2), encoding="utf-8")
    print(json.dumps({"dataset_id": ds_id, **summary}, indent=2))
    return 0 if summary["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
