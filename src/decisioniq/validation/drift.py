"""Compare schema and missingness between two dataset versions."""
import pandas as pd


def compare_versions(baseline: pd.DataFrame, current: pd.DataFrame) -> dict:
    """Missing-rate deltas are percentage points. Empty versions have no rate."""
    if not baseline.columns.is_unique or not current.columns.is_unique:
        raise ValueError("Resolve duplicate column names before comparing versions.")

    def missing_rate(series):
        return float(series.isna().mean() * 100) if len(series) else None

    comparisons = []
    for column in baseline.columns.intersection(current.columns, sort=False):
        before, after = baseline[column], current[column]
        previous_rate, current_rate = missing_rate(before), missing_rate(after)
        comparisons.append({
            "column": column,
            "previous_dtype": str(before.dtype),
            "current_dtype": str(after.dtype),
            "dtype_changed": before.dtype != after.dtype,
            "previous_missing_pct": previous_rate,
            "current_missing_pct": current_rate,
            "missing_delta_pp": (current_rate - previous_rate
                                 if None not in (previous_rate, current_rate) else None),
        })
    return {
        "previous_rows": len(baseline),
        "current_rows": len(current),
        "added_columns": current.columns.difference(baseline.columns, sort=False).tolist(),
        "removed_columns": baseline.columns.difference(current.columns, sort=False).tolist(),
        "columns": comparisons,
    }
