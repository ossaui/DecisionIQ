"""Phase 3 visualization and backend aggregation benchmark.

Generates synthetic datasets with 10,000, 100,000, and 500,000 rows, uploads
them through the real FastAPI stack with an isolated temporary workspace, and
measures the endpoints that feed the visualizations.

Usage:
    .venv/Scripts/python.exe scripts/benchmark_visualization.py
    .venv/Scripts/python.exe scripts/benchmark_visualization.py --out reports/benchmarks/phase3-performance.json
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
import tempfile
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable

from fastapi.testclient import TestClient

from decisioniq.api.main import create_app

SIZES = (10_000, 100_000, 500_000)
REGIONS = ("North", "South", "East", "West", "Central")
CHANNELS = ("Online", "Retail", "Partner")


def build_csv_bytes(rows: int) -> bytes:
    rng = random.Random(42)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["row_id", "order_date", "region", "channel", "units", "revenue", "cost", "active"])
    start = date(2023, 1, 1)
    for index in range(rows):
        units = rng.randint(1, 40)
        revenue = round(units * rng.uniform(8.5, 45.0), 2)
        cost = round(revenue * rng.uniform(0.35, 0.8), 2)
        writer.writerow(
            [
                index + 1,
                (start + timedelta(days=index % 730)).isoformat(),
                REGIONS[index % len(REGIONS)],
                CHANNELS[index % len(CHANNELS)],
                units,
                revenue,
                cost,
                1 if rng.random() > 0.2 else 0,
            ]
        )
    return buffer.getvalue().encode("utf-8")


def timed(call: Callable[[], Any]) -> tuple[Any, float]:
    start = time.perf_counter()
    result = call()
    return result, (time.perf_counter() - start) * 1000.0


def run_size(client: TestClient, rows: int, tmp_dir: Path) -> dict[str, Any]:
    payload = build_csv_bytes(rows)
    csv_path = tmp_dir / f"bench_{rows}.csv"
    csv_path.write_bytes(payload)
    result: dict[str, Any] = {"rows": rows, "csv_bytes": len(payload), "timings_ms": {}, "payload_bytes": {}, "result_counts": {}}
    timings = result["timings_ms"]

    with csv_path.open("rb") as handle:
        response = client.post(
            "/api/v1/datasets/upload",
            files={"file": (csv_path.name, handle, "text/csv")},
            data={"industry": "generic", "auto_analyze": "false"},
        )
    timings["upload_ms"] = round(response.elapsed.total_seconds() * 1000.0, 2)
    response.raise_for_status()
    dataset_id = response.json()["dataset"]["id"]
    version_id = response.json()["dataset"]["active_version_id"]
    result["dataset_id"] = dataset_id

    def call_json(method: str, path: str, **kwargs: Any) -> tuple[dict[str, Any], bytes, float]:
        def invoke() -> Any:
            return client.request(method, path, **kwargs)

        resp, elapsed = timed(invoke)
        resp.raise_for_status()
        content = resp.content
        return resp.json(), content, elapsed

    numeric, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/columns/revenue/inspect", params={"version_id": version_id})
    timings["inspect_numeric_ms"] = round(elapsed, 2)
    result["payload_bytes"]["inspect_numeric"] = len(content)
    result["result_counts"]["numeric_bins"] = len(numeric.get("distribution_bins") or [])
    result["result_counts"]["numeric_observations"] = (numeric.get("distribution_metadata") or {}).get("observations")

    categorical, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/columns/region/inspect", params={"version_id": version_id})
    timings["inspect_categorical_ms"] = round(elapsed, 2)
    result["payload_bytes"]["inspect_categorical"] = len(content)
    result["result_counts"]["categorical_bins"] = len(categorical.get("distribution_bins") or [])
    result["result_counts"]["categorical_other_count"] = (categorical.get("distribution_metadata") or {}).get("other_count")

    preview, content, elapsed = call_json(
        "GET",
        f"/api/v1/datasets/{dataset_id}/preview",
        params={"version_id": version_id, "page": 250, "page_size": 100, "sort_by": "revenue", "sort_dir": "desc", "filter_col": "region", "filter_val": "North"},
    )
    timings["preview_page_100_ms"] = round(elapsed, 2)
    result["payload_bytes"]["preview_page_100"] = len(content)
    result["result_counts"]["preview_rows_returned"] = len(preview.get("rows") or [])
    result["result_counts"]["preview_filtered_rows"] = preview.get("filtered_rows")

    profiling, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/profiling", params={"version_id": version_id})
    timings["profiling_ms"] = round(elapsed, 2)
    result["payload_bytes"]["profiling"] = len(content)
    structural_cols = (((profiling.get("modules") or {}).get("structural") or {}).get("result") or {}).get("columns") or []
    result["result_counts"]["profiled_columns"] = len(structural_cols)

    quality, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/quality", params={"version_id": version_id})
    timings["quality_ms"] = round(elapsed, 2)
    result["payload_bytes"]["quality"] = len(content)
    result["result_counts"]["quality_score"] = quality.get("overall_measured_quality_score")

    temporal, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/temporal")
    timings["temporal_ms"] = round(elapsed, 2)
    result["payload_bytes"]["temporal"] = len(content)
    result["result_counts"]["temporal_points_returned"] = len(temporal.get("series") or [])
    result["result_counts"]["temporal_total_periods"] = temporal.get("total_periods")
    result["result_counts"]["temporal_status"] = temporal.get("status")

    catalog, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/analytics/catalog")
    timings["analytics_catalog_ms"] = round(elapsed, 2)
    result["payload_bytes"]["analytics_catalog"] = len(content)
    result["result_counts"]["catalog_entities"] = len(catalog.get("entities") or [])

    missing, content, elapsed = call_json("GET", f"/api/v1/datasets/{dataset_id}/analytics/entities/missing_values")
    timings["analytics_missing_values_ms"] = round(elapsed, 2)
    result["payload_bytes"]["analytics_missing_values"] = len(content)
    result["result_counts"]["canonical_records"] = len(missing.get("records") or [])

    csv_response, elapsed = timed(lambda: client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/quality_dimensions", params={"format": "csv"}))
    csv_response.raise_for_status()
    csv_content = csv_response.content
    timings["analytics_csv_export_ms"] = round(elapsed, 2)
    result["payload_bytes"]["analytics_quality_csv"] = len(csv_content)
    result["result_counts"]["csv_lines"] = len(csv_content.decode("utf-8").splitlines())

    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="reports/benchmarks/phase3-performance.json")
    args = parser.parse_args()

    all_results: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory(prefix="decisioniq_phase3_bench_", ignore_cleanup_errors=True) as tmp:
        tmp_path = Path(tmp)
        app = create_app(db_path=tmp_path / "bench.sqlite", processed_dir=tmp_path / "processed")
        with TestClient(app) as client:
            for rows in SIZES:
                result = run_size(client, rows, tmp_path)
                all_results.append(result)
                # Remove the generated CSV after upload to keep temp disk use small.
                (tmp_path / f"bench_{rows}.csv").unlink(missing_ok=True)

    output = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "environment": {"platform": "local Windows, FastAPI TestClient in-process"},
        "results": all_results,
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, indent=2), encoding="utf-8")

    print(f"{'rows':>8} | {'upload':>8} | {'inspect#':>8} | {'inspectC':>8} | {'preview':>8} | {'profile':>8} | {'temporal':>8} | {'bins':>4} | {'cat':>3} | {'temporal_pts':>12}")
    for item in all_results:
        t = item["timings_ms"]
        c = item["result_counts"]
        print(
            f"{item['rows']:>8} | {t['upload_ms']:>7.0f}ms | {t['inspect_numeric_ms']:>7.0f}ms | {t['inspect_categorical_ms']:>7.0f}ms | "
            f"{t['preview_page_100_ms']:>7.0f}ms | {t['profiling_ms']:>7.0f}ms | {t['temporal_ms']:>7.0f}ms | "
            f"{c.get('numeric_bins', 0):>4} | {c.get('categorical_bins', 0):>3} | {c.get('temporal_points_returned', 0):>12}"
        )
    print(f"\nSaved detailed results to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
