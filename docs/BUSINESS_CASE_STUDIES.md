# DecisionIQ — Cross-Industry Business Case Studies

> All findings below distinguish strictly between **measured technical results** on the public datasets, **simulated scenario projections** conditioned on stated assumptions, and **realized business impact** (none claimed, as these are public benchmark datasets without live client deployment).

---

## Case Study 1 — Retail (`online_retail_II.xlsx`, 525,461 invoice lines)

1. **Business Problem:** Raw ERP invoice exports mix customer purchases, cancellations (`C` prefix), manual fee adjustments (`M`), accounting bad-debt entries (`A` prefix / StockCode `B`), and 2,121 negative-quantity zero-price warehouse adjustments without clear separation—distorting revenue, returns, and schema validation.
2. **Stakeholder Objective:** Separate genuine data errors from legitimate operational events, quantify net vs gross revenue and cancellation rates, and model demand/return-reduction scenarios.
3. **Data Limitations:** Missing unit cost prevents profit/margin calculation (honestly marked `not_applicable`). 107,927 lines lack `Customer ID` (20.54%), limiting customer-level segmentation to identified buyers.
4. **Analytical Methodology:** Universal Excel ingestion -> fixed `allow_numeric_strings` schema check -> `ContextualValidationEngine` (`RET001`/`RET002`/bad-debt/zero-price) -> Retail BI Adapter -> Temporal & Forecasting -> What-If Monte Carlo Simulation.
5. **Technical Implementation:** `UniversalDataLoader`, `SchemaValidator`, `ContextualValidationEngine`, `BusinessIntelligenceEngine`, `DecisionStudioEngine`.
6. **Verified Findings (Measured):**
   - `RET001` flagged 1 manual cancellation anomaly (`C496350`, `StockCode=M`, `Quantity=1`, `Price=373.57`) -> `suspicious`.
   - `RET002` flagged 2,121 non-`C` negative-quantity rows, decomposed contextually into documented warehouse write-offs/damages (`legitimate_business_event`) and unlabeled null/`?` lines (`ambiguous_review`).
   - 3 negative-price rows (`A506401`, `A516228`, `A528059`) identified as `Adjust bad debt` (`legitimate_business_event`).
   - Initial Excel ingestion processed 525,461 rows × 8 columns without silent deletion.
7. **Proposed Business Actions:** Register predicate exceptions for documented warehouse write-offs, audit `C496350`, and exclude null `Customer ID` rows from RFM cohorts while keeping them in gross sales totals.
8. **Estimated Impact (Simulated):** Simulated return-reduction and demand levers in Decision Studio expose P05/P50/P95 contribution bounds conditioned on user-supplied cost ratio assumptions (default 65%).
9. **Limitations:** No COGS/cost column; no inventory stock-on-hand table.
10. **Reproducibility:** Launch **Retail Demo** in `Datasets & Upload` or call `POST /api/v1/datasets/demo/retail`.

---

## Case Study 2 — Banking (`bank-full.csv`, 45,211 marketing records)

1. **Business Problem:** Direct term-deposit marketing campaigns incur call-center cost across imbalanced conversion outcomes; analysts must also avoid post-contact leakage (`duration`).
2. **Stakeholder Objective:** Assess data quality, discover high-converting customer segments, model conversion propensity without leakage, and optimize outreach budget across job/contact segments.
3. **Data Limitations:** Target `y` (`yes`/`no`) is imbalanced (~11.7% positive); `duration` is only known after a call finishes.
4. **Analytical Methodology:** Semicolon CSV auto-detection -> Contract & Business Rule validation (`BNK001–003`) -> Banking BI Adapter -> Feasibility & Leakage Screening -> Stratified ML Benchmark (excluding `duration` for pre-call scoring) -> LP Outreach Allocation.
5. **Technical Implementation:** `UniversalDataLoader`, `BusinessRuleEngine`, `MLStudioEngine`, `ExplainabilityEngine`, `DecisionStudioEngine`.
6. **Verified Findings (Measured):**
   - Zero schema, constraint, or business rule violations (`BNK001–003` passed across all 45,211 rows).
   - `MLStudioEngine.assess_feasibility` automatically flags `duration` as a post-contact leakage risk when `y` is selected as target.
7. **Proposed Business Actions:** Exclude `duration` in pre-call propensity scoring, prioritize `PR-AUC` over raw accuracy due to class imbalance, and allocate call capacity via LP optimization.
8. **Estimated Impact (Simulated):** LP segment allocation (`POST /api/v1/datasets/{id}/decision/optimize`) estimates relative conversion-value lift over equal-budget outreach under assumed conversion value and call cost.
9. **Limitations:** Historical campaign data lacks customer lifetime value and macro interest-rate covariates.
10. **Reproducibility:** Launch **Banking Demo** or call `POST /api/v1/datasets/demo/banking`.

---

## Case Study 3 — Manufacturing (`ai4i2020.csv`, 10,000 telemetry rows)

1. **Business Problem:** Industrial telemetry combines temperature, torque, rotational speed, and tool wear with rare failure events; inconsistent failure labels or undetected sensor anomalies undermine predictive maintenance.
2. **Stakeholder Objective:** Verify telemetry consistency, detect multivariate sensor anomalies, evaluate predictive maintenance feasibility without component-flag leakage, and compare preventive maintenance cost trade-offs.
3. **Data Limitations:** Synthetic predictive maintenance benchmark; `Machine failure` rate is low (~3.39%) and component indicators (`TWF`, `HDF`, `PWF`, `OSF`, `RNF`) directly encode the failure event.
4. **Analytical Methodology:** Schema & primary key (`UDI`) validation -> Manufacturing rules (`MFG001–005`) -> Consistency & VIF multicollinearity -> Isolation Forest + LOF anomaly triage -> Leakage-screened ML benchmark -> Maintenance What-If simulation.
5. **Technical Implementation:** `SchemaValidator`, `DataConsistencyEngine`, `MulticollinearityProfiler`, `AnomalyIntelligenceEngine`, `MLStudioEngine`, `DecisionStudioEngine`.
6. **Verified Findings (Measured):**
   - All 14 columns pass schema and `MFG001–005` consistency rules across 10,000 rows; `UDI` uniqueness verified.
   - `MLStudioEngine.assess_feasibility` flags `TWF/HDF/PWF/OSF/RNF` as direct target leakage if left in predictors for `Machine failure`.
   - `AnomalyIntelligenceEngine` surfaces extreme torque/speed/temperature combinations coinciding with recorded failures.
7. **Proposed Business Actions:** Exclude component failure flags when training pre-failure predictors; prioritize high-recall objective and monitor `Torque [Nm]` × `Rotational speed [rpm]` mechanical power limits.
8. **Estimated Impact (Simulated):** Maintenance policy simulation compares unplanned failure exposure against preventive inspection frequency under configurable unit cost assumptions.
9. **Limitations:** Dataset lacks timestamps, preventing time-series forecasting (honestly marked `not_applicable` by `TemporalIntelligenceEngine`).
10. **Reproducibility:** Launch **Manufacturing Demo** or call `POST /api/v1/datasets/demo/manufacturing`.
