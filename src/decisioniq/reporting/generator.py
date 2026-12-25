"""Automated audience-tailored reporting with functional PDF, HTML, JSON, CSV, and Excel exports."""

from __future__ import annotations

import io
from html import escape
import json
import textwrap
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
import pandas as pd


ReportAudience = Literal["executive", "data_quality", "statistical", "ml", "decision"]
ExportFormat = Literal["pdf", "html", "json", "csv", "xlsx"]


def spreadsheet_rows(rows):
    def safe(value):
        if isinstance(value, str) and value.lstrip().lstrip("\ufeff").lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠")):
            return "'" + value
        return value
    return pd.DataFrame([{k: safe(v) for k, v in row.items()} for row in rows])


class ReportGenerator:
    """Build evidence-grounded reports and export them to PDF, HTML, JSON, CSV, and Excel."""

    @staticmethod
    def build_report_payload(
        audience: ReportAudience,
        *,
        dataset_name: str,
        industry: str,
        row_count: int,
        column_count: int,
        context: dict[str, Any],
    ) -> dict[str, Any]:
        generated_at = datetime.now(timezone.utc).isoformat()
        quality = context.get("quality") or {}
        validation = context.get("validation") or {}
        consistency = context.get("consistency") or {}
        profiling = context.get("profiling") or {}
        anomalies = context.get("anomalies") or {}
        relationships = context.get("relationships") or {}
        bi = context.get("business") or {}
        ml = context.get("ml") or {}
        explain = context.get("explainability") or {}
        decision = context.get("decision") or {}
        trust = context.get("trust") or {}

        sections: list[dict[str, Any]] = []

        if audience == "executive":
            sections = [
                {
                    "title": "Dataset & Business Overview",
                    "items": [
                        f"Active dataset: {dataset_name} ({industry} adapter)",
                        f"Dimensions: {row_count:,} records × {column_count} columns",
                        f"Measured Data Quality Score: {quality.get('overall_measured_quality_score', 'Not evaluated')}%"
                        + (f" (Grade {quality.get('quality_grade')})" if quality.get("quality_grade") else ""),
                    ],
                },
                {
                    "title": "Key Business KPIs",
                    "items": [
                        f"{k['name']}: {k['value']} {k['unit']} [{k['status']}] — {k['formula']}"
                        for k in (bi.get("kpis") or [])[:8]
                    ] or ["Run Business Intelligence to compute domain KPIs."],
                },
                {
                    "title": "Data Trust & Operational Risks",
                    "items": [
                        f"Validation affected rows: {validation.get('summary', {}).get('affected_rows', 0):,}",
                        f"Consistency issues: {consistency.get('summary', {}).get('total_issues', 0)}",
                        f"Trust status: {trust.get('trust_status', 'Not evaluated')} (Stability: {trust.get('recommendation_stability_score', 'N/A')}/100)",
                    ],
                },
                {
                    "title": "Recommended Actions & Limitations",
                    "items": [
                        decision.get("disclaimer") or "Simulated decision scenarios require assumption sign-off before execution.",
                        "Correlations and diagnostic decompositions indicate association, not proven causation.",
                    ],
                },
            ]
        elif audience == "data_quality":
            dims = quality.get("dimensions") or []
            sections = [
                {
                    "title": "7-Dimension Quality Assessment",
                    "items": [
                        f"{d['dimension'].replace('_', ' ').title()}: {d['score'] if d['score'] is not None else 'N/A'} "
                        f"({d['measurement_type']}) — {d['evidence']}"
                        for d in dims
                    ] or ["Quality scorer has not been executed."],
                },
                {
                    "title": "Contextual Business Validation & Exceptions",
                    "items": [
                        f"{iss['rule_id']} ({iss['severity']}): {iss['affected_rows']:,} affected rows "
                        f"(excepted={iss.get('excepted_rows', 0):,})"
                        for iss in (validation.get("issues") or [])
                    ] or ["No business rule violations detected."],
                },
                {
                    "title": "Consistency & Anomalies",
                    "items": [
                        f"{iss['issue_type']}: {iss['affected_rows']:,} rows — {iss['suggested_remediation']}"
                        for iss in (consistency.get("issues") or [])
                    ] or ["No structural or entity consistency conflicts flagged."],
                },
            ]
        elif audience == "statistical":
            stat_cols = (profiling.get("modules", {}).get("statistical", {}).get("result") or {}).get("columns", [])
            num_rels = (relationships.get("base_relationships") or {}).get("numeric_relationships", [])
            sections = [
                {
                    "title": "Descriptive & Distribution Summaries",
                    "items": [
                        f"{c['column_name']}: mean={c.get('central_tendency', {}).get('mean')}, "
                        f"median={c.get('central_tendency', {}).get('median')}, "
                        f"std={c.get('dispersion', {}).get('standard_deviation')}, "
                        f"skew={c.get('distribution', {}).get('skewness')}"
                        for c in stat_cols[:12] if c.get("status") == "profiled"
                    ] or ["No continuous numeric profiles available."],
                },
                {
                    "title": "Top Statistical Relationships (FDR-Adjusted)",
                    "items": [
                        f"{r['column_a']} × {r['column_b']} ({r['method']}): r={r['coefficient']:+.4f}, "
                        f"adj_p={r.get('adjusted_p_value')} ({r['strength']})"
                        for r in num_rels[:12]
                    ] or ["No eligible numeric relationship pairs computed."],
                },
                {
                    "title": "Methodological Limitations",
                    "items": [
                        "Statistical significance does not imply practical or business significance.",
                        "Associations observed in historical records do not prove causation.",
                    ],
                },
            ]
        elif audience == "ml":
            lb = ml.get("leaderboard") or []
            card = ml.get("model_card") or {}
            sections = [
                {
                    "title": "ML Feasibility & Methodology",
                    "items": [
                        f"Task: {ml.get('task_type', 'Not run')} | Target: {ml.get('target_column', 'None')} | Split: {ml.get('split_strategy', 'N/A')}",
                        f"Feasible: {(ml.get('feasibility') or {}).get('feasible', 'Unknown')}",
                    ],
                },
                {
                    "title": "Model Leaderboard (Held-Out Test)",
                    "items": [
                        f"{m['model_name']}: score={m['selection_score']}, train_time={m['training_seconds']}s, test={m['test_metrics']}"
                        for m in lb
                    ] or ["No ML models trained yet."],
                },
                {
                    "title": "Explainability & Model Card Limitations",
                    "items": (card.get("limitations") or []) + [
                        f"Top global drivers: {', '.join(f['feature'] for f in (explain.get('permutation_importance') or [])[:5])}"
                    ],
                },
            ]
        else:  # decision
            mc = decision.get("uncertainty_monte_carlo") or {}
            sections = [
                {
                    "title": "Decision Scenario & Baseline Comparison",
                    "items": [
                        f"Scenario Type: {decision.get('scenario_type', 'Not simulated')}",
                        f"Metric: {decision.get('metric_name', 'N/A')}",
                        f"Baseline Outcome: {decision.get('baseline_outcome', 'N/A')} -> Proposed Outcome: {decision.get('proposed_outcome', 'N/A')}",
                        f"Estimated Improvement: {decision.get('estimated_improvement', 'N/A')} ({decision.get('estimated_improvement_pct', 'N/A')}%)",
                    ],
                },
                {
                    "title": "Monte Carlo Uncertainty & Sensitivity",
                    "items": [
                        f"Trials: {mc.get('trials', 'N/A')} | P05={mc.get('p05', 'N/A')} | P50={mc.get('p50', 'N/A')} | P95={mc.get('p95', 'N/A')}",
                        f"Probability of beating baseline: {mc.get('prob_beat_baseline_pct', 'N/A')}%",
                    ],
                },
                {
                    "title": "Trust Gates & Risks",
                    "items": [
                        f"{g['gate']}: {g['status'].upper()} (observed={g['observed']}, threshold={g['threshold']})"
                        for g in (trust.get("gates") or [])
                    ] or ["Run Decision Reliability to verify Trust Gates."],
                },
            ]

        return {
            "report_type": audience,
            "title": f"DecisionIQ {audience.replace('_', ' ').title()} Report",
            "dataset_name": dataset_name,
            "industry": industry,
            "generated_at": generated_at,
            "dimensions": {"rows": row_count, "columns": column_count},
            "sections": sections,
            "raw_summary": {
                "quality": quality.get("overall_measured_quality_score"),
                "validation_affected": validation.get("summary", {}).get("affected_rows"),
                "best_model": ml.get("best_model"),
                "trust_status": trust.get("trust_status"),
            },
        }

    @staticmethod
    def export_bytes(payload: dict[str, Any], fmt: ExportFormat) -> tuple[bytes, str, str]:
        """Serialize a report payload into bytes, content_type, and file_extension."""
        if fmt == "json":
            data = json.dumps(payload, indent=2, ensure_ascii=False, allow_nan=False).encode("utf-8")
            return data, "application/json", "json"

        if fmt == "csv":
            rows = []
            for sec in payload["sections"]:
                for item in sec["items"]:
                    rows.append({"section": sec["title"], "finding": item})
            buf = io.StringIO()
            spreadsheet_rows(rows).to_csv(buf, index=False)
            return buf.getvalue().encode("utf-8"), "text/csv", "csv"

        if fmt == "xlsx":
            buf = io.BytesIO()
            rows = [
                {"Section": sec["title"], "Analytical Finding": item}
                for sec in payload["sections"]
                for item in sec["items"]
            ]
            meta_rows = [
                {"Field": "Title", "Value": payload["title"]},
                {"Field": "Dataset", "Value": payload["dataset_name"]},
                {"Field": "Industry", "Value": payload["industry"]},
                {"Field": "Generated At", "Value": payload["generated_at"]},
                {"Field": "Rows", "Value": payload["dimensions"]["rows"]},
                {"Field": "Columns", "Value": payload["dimensions"]["columns"]},
            ]
            with pd.ExcelWriter(buf, engine="openpyxl") as writer:
                spreadsheet_rows(meta_rows).to_excel(writer, sheet_name="Overview", index=False)
                spreadsheet_rows(rows).to_excel(writer, sheet_name="Findings", index=False)
            return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"

        if fmt == "html":
            sec_html = "\n".join(
                f"<section style='background:#FFFFFF;border:1px solid #C4C5D9;border-radius:12px;padding:20px;margin-bottom:16px;'>"
                f"<h2 style='margin:0 0 10px 0;color:#0032C7;font-size:16px;'>{escape(str(sec['title']))}</h2>"
                f"<ul style='margin:0;padding-left:20px;color:#1A1B25;line-height:1.6;'>"
                + "".join(f"<li>{escape(str(item))}</li>" for item in sec["items"])
                + "</ul></section>"
                for sec in payload["sections"]
            )
            html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{escape(str(payload['title']))}</title></head>
<body style="font-family:'Instrument Sans',system-ui,sans-serif;background:#F7F9FC;color:#1A1B25;max-width:960px;margin:32px auto;padding:0 24px;">
  <header style="border-bottom:2px solid #0032C7;padding-bottom:16px;margin-bottom:24px;">
    <div style="font-size:12px;font-weight:600;color:#006A61;text-transform:uppercase;letter-spacing:0.5px;">DecisionIQ · From Untrusted Data to Trusted Decisions</div>
    <h1 style="margin:6px 0 4px 0;font-size:26px;">{escape(str(payload['title']))}</h1>
    <div style="font-family:monospace;font-size:13px;color:#444656;">{escape(str(payload['dataset_name']))} · {escape(str(payload['industry']))} · {payload['dimensions']['rows']:,} rows × {escape(str(payload['dimensions']['columns']))} cols · {escape(str(payload['generated_at']))}</div>
  </header>
  {sec_html}
</body></html>"""
            return html.encode("utf-8"), "text/html", "html"

        # PDF via matplotlib PdfPages
        buf = io.BytesIO()
        with PdfPages(buf) as pdf:
            fig = plt.figure(figsize=(8.5, 11))
            fig.patch.set_facecolor("#F7F9FC")
            ax = fig.add_axes([0.07, 0.05, 0.86, 0.90])
            ax.axis("off")

            y = 0.96
            ax.text(0.0, y, "DECISIONIQ · UNIVERSAL DATA INTELLIGENCE PLATFORM", fontsize=9, fontweight="bold", color="#006A61", transform=ax.transAxes)
            y -= 0.035
            ax.text(0.0, y, payload["title"], fontsize=18, fontweight="bold", color="#1A1B25", transform=ax.transAxes)
            y -= 0.028
            ax.text(
                0.0, y,
                f"Dataset: {payload['dataset_name']}  |  Industry: {payload['industry']}  |  "
                f"{payload['dimensions']['rows']:,} rows × {payload['dimensions']['columns']} cols",
                fontsize=9.5, color="#444656", transform=ax.transAxes,
            )
            y -= 0.015
            ax.plot([0, 1], [y, y], color="#0032C7", linewidth=1.5, transform=ax.transAxes)
            y -= 0.03

            for sec in payload["sections"]:
                if y < 0.14:
                    pdf.savefig(fig)
                    plt.close(fig)
                    fig = plt.figure(figsize=(8.5, 11))
                    fig.patch.set_facecolor("#F7F9FC")
                    ax = fig.add_axes([0.07, 0.05, 0.86, 0.90])
                    ax.axis("off")
                    y = 0.94
                ax.text(0.0, y, sec["title"], fontsize=12, fontweight="bold", color="#0032C7", transform=ax.transAxes)
                y -= 0.025
                for item in sec["items"]:
                    wrapped = textwrap.wrap(f"• {item}", width=92)
                    for line in wrapped:
                        if y < 0.07:
                            pdf.savefig(fig)
                            plt.close(fig)
                            fig = plt.figure(figsize=(8.5, 11))
                            fig.patch.set_facecolor("#F7F9FC")
                            ax = fig.add_axes([0.07, 0.05, 0.86, 0.90])
                            ax.axis("off")
                            y = 0.94
                        ax.text(0.015, y, line, fontsize=9.2, color="#1A1B25", transform=ax.transAxes)
                        y -= 0.021
                y -= 0.018

            pdf.savefig(fig)
            plt.close(fig)

        return buf.getvalue(), "application/pdf", "pdf"
