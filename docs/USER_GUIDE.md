# DecisionIQ — User Guide

## End-to-End Analytical Workflow

1. **Create or Select a Workspace (`Projects`):** Group datasets and experiments into isolated projects. Demo workspaces (`Retail`, `Banking`, `Manufacturing`) are strictly separated and labeled `DEMO`.
2. **Upload or Launch Demo (`Datasets & Upload`):** Drag and drop CSV, multi-sheet Excel (`.xlsx`), Parquet, JSON, or SQLite files. DecisionIQ hashes and archives the raw file untouched, infers physical dtypes, and classifies semantic column roles with confidence scores. Edit semantic overrides whenever domain context differs.
3. **Explore Data (`Dataset Explorer`):** Inspect column distributions, quantiles (`Min`, `P25`, `Median`, `P75`, `P99`), skewness, kurtosis, and outliers in `Visual Profile`, or switch to `Data Grid (Paginated)` for server-side sorting, filtering, global search, null highlighting, and page CSV export.
4. **Verify Trust (`Data Quality`, `Contracts & Rules`, `Consistency & Clean`, `Anomaly Intelligence`, `Drift Monitoring`):**
   - Review the 7 quality dimensions (measured vs inferred proxies).
   - Edit schema and range constraints visually in the Data Contract Builder without editing YAML.
   - Triage contextual rule violations (such as retail `RET001`/`RET002` returns and warehouse adjustments) and register auditable rule exceptions.
   - Preview transformations (`Preview Impact`) before creating a new dataset version (`Apply & Save Version`), or `Rollback` at any time.
5. **Analyze (`Statistical Intelligence`, `Missing-Value Intel`, `Relationship Network`, `Temporal Intelligence`, `Business Intelligence`, `Diagnostic Root-Cause`):**
   - Click any correlation heatmap cell to inspect pair statistics and open the right-side Context & Evidence panel.
   - Review honest `Not Applicable` indicators when datasets lack required prerequisites (e.g., no datetime column for temporal analysis).
6. **Predict (`ML Studio & Compare`, `Forecasting`, `Explainability & Card`):**
   - Check ML feasibility and leakage warnings before training.
   - Compare baseline and tree/linear/boosting models on held-out test splits, inspect ROC/residuals, feature importance, local row explanations, and the Model Card.
7. **Decide & Report (`Decision & Simulator`, `Decision Reliability`, `AI Analyst & SQL`, `Automated Reports`):**
   - Adjust scenario levers to run Monte Carlo simulations and solve constrained LP resource allocation.
   - Check Trust Gates before acting on recommendations.
   - Query the grounded AI Analyst or run read-only DuckDB SQL (`SELECT ... FROM dataset`), and export `PDF`, `HTML`, `XLSX`, `CSV`, or `JSON` reports.

## Keyboard Shortcuts

- `Ctrl+K` (or `Cmd+K` on macOS): Open the global Command Palette to jump between modules, switch datasets, or toggle Light/Dark theme.
