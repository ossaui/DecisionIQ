import numpy as np
import pandas as pd
import pytest

from decisioniq.validation import (
    ColumnContract,
    ContextualValidationEngine,
    DatasetContract,
    RuleException,
    RuleExceptionManager,
    SchemaValidator,
    load_business_rules,
    load_industry_contract,
)


def test_mixed_excel_string_identifiers_accepted_by_default():
    contract = load_industry_contract("retail")
    df = pd.DataFrame({
        "Invoice": [489434, "C489449", "A506401"],
        "StockCode": [85048, "85048A", "POST"],
        "Description": ["RED RETROSPOT", 21494, "POSTAGE"],
        "Quantity": [12, -2, 1],
        "InvoiceDate": pd.to_datetime(["2009-12-01", "2009-12-01", "2010-04-29"]),
        "Price": [1.95, 2.55, 18.0],
        "Customer ID": [13085.0, 13085.0, np.nan],
        "Country": ["United Kingdom", "United Kingdom", "United Kingdom"],
    })
    res = SchemaValidator(contract).validate(df)
    assert res["status"] == "passed"
    assert res["summary"]["affected_rows"] == 0


def test_strict_string_contract_flags_numeric_when_disabled():
    contract = DatasetContract(
        name="Strict strings",
        industry="test",
        grain="row",
        columns={"code": ColumnContract(dtype="string", allow_numeric_strings=False)},
    )
    df = pd.DataFrame({"code": [12345, "ABC"]})
    res = SchemaValidator(contract).validate(df)
    assert res["status"] == "failed"
    assert res["summary"]["affected_rows"] == 1


def test_retail_contextual_validation_distinguishes_events_and_exceptions():
    rule_set = load_business_rules("retail")
    df = pd.DataFrame({
        "Invoice": ["C496350", "489663", "489521", "490000", "A506401", "489434"],
        "StockCode": ["M", "35605A", "21646", "21733", "B", "85048"],
        "Description": ["Manual", "damages", None, "REAL PRODUCT", "Adjust bad debt", "GIFT BAG"],
        "Quantity": [1, -117, -50, -10, 1, 5],
        "Price": [373.57, 0.0, 0.0, 4.95, -53594.36, 0.0],
        "Customer ID": [np.nan, np.nan, np.nan, 14001.0, np.nan, 13085.0],
    })
    engine = ContextualValidationEngine(rule_set)
    rep = engine.validate(df, include_row_positions=True)
    assert rep["status"] == "failed"
    assert rep["disposition_summary"]["suspicious"] == 2  # C496350 manual + priced negative qty
    assert rep["disposition_summary"]["legitimate_business_event"] == 1  # damages write-off
    assert rep["disposition_summary"]["ambiguous_review"] == 1  # unlabeled null-desc write-off
    assert any(ev["event_type"] == "accounting_bad_debt_adjustment" for ev in rep["contextual_events"])

    # Now register an exception for documented write-offs under RET002
    mgr = RuleExceptionManager()
    mgr.add_exception(
        RuleException(
            rule_id="RET002",
            industry="retail",
            scope="predicate",
            predicate_column="Description",
            predicate_pattern=r"damages|missing|lost",
            justification="Approved warehouse shrinkage log",
        )
    )
    rep2 = ContextualValidationEngine(rule_set, mgr).validate(df)
    assert rep2["disposition_summary"]["accepted_exception"] == 1
    assert len(rep2["audit_trail"]) == 1
