import pandas as pd
import pytest

from decisioniq.validation.drift import compare_versions


def test_schema_and_missingness_delta():
    baseline = pd.DataFrame({"value": [1, 2], "old": [3, 4]})
    current = pd.DataFrame({"value": [None, 2], "new": [3, 4]})
    result = compare_versions(baseline, current)
    assert result["added_columns"] == ["new"]
    assert result["removed_columns"] == ["old"]
    assert result["columns"][0]["dtype_changed"]
    assert result["columns"][0]["missing_delta_pp"] == 50
    assert compare_versions(baseline.iloc[:0], current)["columns"][0]["missing_delta_pp"] is None


def test_duplicate_column_names_are_ambiguous():
    frame = pd.DataFrame([[1, 2]], columns=["a", "a"])
    with pytest.raises(ValueError, match="duplicate"):
        compare_versions(frame, frame)
