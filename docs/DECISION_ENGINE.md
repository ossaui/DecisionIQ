# DecisionIQ — Prescriptive Decision & Reliability Engine

## Capabilities (`src/decisioniq/decision/studio.py`)

1. **Interactive What-If & Monte Carlo Simulation (`simulate_what_if`):**
   - Evaluates domain-grounded baselines (retail net contribution, manufacturing maintenance vs failure cost, banking campaign net value, or generic objective) against user-adjusted levers (`demand_change_pct`, `price_change_pct`, `cost_change_pct`, `return_reduction_pct`).
   - Runs 2,000 Monte Carlo trials with uncertainty around each lever to report P05, P50, P95, and probability of beating baseline.
   - Generates a $\pm 10\text{pp}$ sensitivity tornado ranking levers by swing impact.
2. **Constrained Linear Programming (`optimize_allocation`):**
   - Uses `scipy.optimize.linprog` (HiGHS solver) to allocate limited budget across segments subject to `min_share_per_segment`, `max_share_per_segment`, and total `budget_cap`, trading off expected segment return against volatility.
3. **Decision Reliability & Trust Gates (`evaluate_reliability_and_trust`):**
   - Evaluates 5 configurable gates: `data_quality_gate`, `completeness_gate`, `schema_and_drift_gate`, `model_confidence_gate`, and `decision_stability_gate`.
   - Stress-tests stability under 5% injected missingness, 5% Gaussian measurement noise, and 5% duplicate row injection.
   - Simulated projections are explicitly labeled as assumption-conditioned estimates, never realized business impact.
