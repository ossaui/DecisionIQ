"""Scale and cross-industry benchmark for DecisionIQ (1k, 10k, 100k, and ~525k rows)."""

from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path

import numpy as np
import pandas as pd
import psutil

from decisioniq.ai import AIAnalystEngine
from decisioniq.ingestion import UniversalDataLoader
from decisioniq.profiling import UniversalProfiler
from decisioniq.utils.config import PROJECT_ROOT, load_config, load_industry_config
from decisioniq.validation import ConstraintValidator, ContextualValidationEngine, SchemaValidator, load_business_rules, load_industry_contract


def run_scale_benchmark():
    proc = psutil.Process()
    results = []
    rng = np.random.default_rng(42)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        cfg = load_config()
        cfg["storage"]["raw_path"] = str(tmp_dir / "raw")
        loader = UniversalDataLoader(cfg)

        for n in (1_000, 10_000, 100_000):
            df_gen = pd.DataFrame({
                "id": np.arange(1, n + 1),
                "segment": rng.choice(["NA", "EMEA", "APAC"], size=n),
                "amount": rng.normal(100, 25, size=n).round(2),
                "quantity": rng.integers(1, 50, size=n),
            })
            csv_path = tmp_dir / f"scale_{n}.csv"
            df_gen.to_csv(csv_path, index=False)

            t0 = time.perf_counter()
            df, _ = loader.load_universal(csv_path, preserve_raw=False)
            ingest_s = round(time.perf_counter() - t0, 4)

            t1 = time.perf_counter()
            UniversalProfiler(cfg).profile(df)
            prof_s = round(time.perf_counter() - t1, 4)

            t2 = time.perf_counter()
            AIAnalystEngine.run_readonly_sql(df, "SELECT segment, COUNT(*) AS n, AVG(amount) AS avg_amt FROM dataset GROUP BY segment")
            query_s = round(time.perf_counter() - t2, 4)

            rss_mb = round(proc.memory_info().rss / 1024**2, 2)
            results.append({
                "dataset": f"synthetic_{n}",
                "rows": n,
                "ingestion_seconds": ingest_s,
                "profiling_seconds": prof_s,
                "duckdb_query_seconds": query_s,
                "rss_mb": rss_mb,
            })

        # Real cross-industry datasets
        for industry, rel_path in [
            ("manufacturing", "data/external/manufacturing/ai4i2020.csv"),
            ("banking", "data/external/banking/bank-full.csv"),
            ("retail", "data/external/retail/online_retail_II.xlsx"),
        ]:
            path = PROJECT_ROOT / rel_path
            if not path.is_file():
                continue
            ind_cfg = load_industry_config(industry)
            ind_cfg["storage"]["raw_path"] = str(tmp_dir / "raw")

            t0 = time.perf_counter()
            df, _ = UniversalDataLoader(ind_cfg).load_universal(path, preserve_raw=False)
            ingest_s = round(time.perf_counter() - t0, 4)

            t1 = time.perf_counter()
            UniversalProfiler(ind_cfg).profile(df)
            prof_s = round(time.perf_counter() - t1, 4)

            contract = load_industry_contract(industry)
            rules = load_business_rules(industry)
            t2 = time.perf_counter()
            schema_rep = SchemaValidator(contract).validate(df)
            ConstraintValidator(contract).validate(df)
            val_rep = ContextualValidationEngine(rules).validate(df)
            val_s = round(time.perf_counter() - t2, 4)

            t3 = time.perf_counter()
            AIAnalystEngine.run_readonly_sql(df, "SELECT COUNT(*) AS n FROM dataset")
            query_s = round(time.perf_counter() - t3, 4)

            rss_mb = round(proc.memory_info().rss / 1024**2, 2)
            results.append({
                "dataset": path.name,
                "industry": industry,
                "rows": len(df),
                "columns": len(df.columns),
                "ingestion_seconds": ingest_s,
                "profiling_seconds": prof_s,
                "validation_seconds": val_s,
                "schema_affected_rows": schema_rep["summary"]["affected_rows"],
                "contextual_dispositions": val_rep["disposition_summary"],
                "duckdb_query_seconds": query_s,
                "rss_mb": rss_mb,
            })

    out = PROJECT_ROOT / "reports" / "benchmarks" / "platform_scale_benchmark.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    run_scale_benchmark()
