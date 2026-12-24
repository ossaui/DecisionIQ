"""Configurable industry-agnostic Business Intelligence engine with domain adapters and custom KPIs."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from decisioniq.utils.retail import is_supermarket_schema


class BusinessIntelligenceEngine:
    """Compute grounded KPIs and segment breakdowns across retail, banking, manufacturing, and generic modes."""

    @staticmethod
    def _kpi(
        kpi_id: str,
        name: str,
        value: float | int | None,
        unit: str,
        formula: str,
        source_columns: list[str],
        aggregation: str,
        filters: str = "None",
        status: str = "computed",
        limitations: str = "",
    ) -> dict[str, Any]:
        return {
            "id": kpi_id,
            "name": name,
            "value": round(float(value), 4) if isinstance(value, (int, float, np.number)) and np.isfinite(value) else None,
            "unit": unit,
            "formula": formula,
            "source_columns": source_columns,
            "filters": filters,
            "aggregation": aggregation,
            "status": status,
            "limitations": limitations,
        }

    def _retail_adapter(self, df: pd.DataFrame) -> dict[str, Any]:
        if is_supermarket_schema(df):
            return self._supermarket_adapter(df)
        kpis: list[dict[str, Any]] = []
        segments: dict[str, Any] = {}
        cols = set(df.columns)

        if {"Quantity", "Price"}.issubset(cols):
            qty = pd.to_numeric(df["Quantity"], errors="coerce").fillna(0)
            price = pd.to_numeric(df["Price"], errors="coerce").fillna(0)
            line_rev = qty * price

            inv = df["Invoice"].astype(str) if "Invoice" in cols else pd.Series([""] * len(df))
            is_cancel = inv.str.startswith("C")
            is_bad_debt = inv.str.startswith("A") | (price < 0)
            is_purchase = (qty > 0) & (price > 0) & ~is_cancel & ~is_bad_debt

            gross_rev = float(line_rev[is_purchase].sum())
            returns_val = float(line_rev[is_cancel].sum())
            net_rev = float(line_rev[~is_bad_debt].sum())
            total_lines = len(df)
            cancel_lines = int(is_cancel.sum())
            zero_price_lines = int((price == 0).sum())

            kpis.extend([
                self._kpi("ret_gross_revenue", "Gross Sales Revenue", gross_rev, "currency",
                          "SUM(Quantity * Price)", ["Quantity", "Price", "Invoice"], "sum",
                          filters="Quantity > 0, Price > 0, not cancelled/bad-debt"),
                self._kpi("ret_returns_value", "Cancellation / Return Value", returns_val, "currency",
                          "SUM(Quantity * Price)", ["Quantity", "Price", "Invoice"], "sum",
                          filters="Invoice startswith 'C'"),
                self._kpi("ret_net_revenue", "Net Merchandise Revenue", net_rev, "currency",
                          "SUM(Quantity * Price)", ["Quantity", "Price", "Invoice"], "sum",
                          filters="Excludes accounting bad-debt adjustments"),
                self._kpi("ret_cancellation_rate", "Cancellation Line Rate", cancel_lines / max(1, total_lines) * 100, "%",
                          "COUNT(cancelled) / COUNT(*) * 100", ["Invoice"], "rate",
                          filters="Invoice startswith 'C'"),
                self._kpi("ret_zero_price_lines", "Zero-Price Adjustment Lines", zero_price_lines, "rows",
                          "COUNT(Price == 0)", ["Price"], "count"),
            ])

            if "Invoice" in cols:
                n_invoices = int(df.loc[is_purchase, "Invoice"].nunique())
                aov = gross_rev / n_invoices if n_invoices else None
                kpis.append(self._kpi("ret_aov", "Average Order Value (Gross)", aov, "currency",
                                      "Gross Revenue / COUNT(DISTINCT Purchase Invoices)", ["Invoice", "Quantity", "Price"], "ratio"))

            if "Customer ID" in cols:
                cust_df = df.loc[is_purchase & df["Customer ID"].notna()].copy()
                if not cust_df.empty:
                    cust_df["_rev"] = line_rev.loc[cust_df.index]
                    cust_summary = cust_df.groupby("Customer ID", observed=True).agg(
                        orders=("Invoice", "nunique") if "Invoice" in cols else ("_rev", "count"),
                        spend=("_rev", "sum"),
                    )
                    repeat_rate = float((cust_summary["orders"] > 1).mean() * 100)
                    kpis.append(self._kpi("ret_repeat_customer_rate", "Repeat Customer Rate", repeat_rate, "%",
                                          "COUNT(orders > 1) / COUNT(customers) * 100", ["Customer ID", "Invoice"], "rate",
                                          filters="Non-null Customer ID purchase lines",
                                          limitations="Excludes guest/unregistered rows with null Customer ID."))
                    segments["top_customers"] = [
                        {"customer_id": str(idx), "orders": int(row["orders"]), "spend": round(float(row["spend"]), 2)}
                        for idx, row in cust_summary.sort_values("spend", ascending=False).head(10).iterrows()
                    ]

            if "Country" in cols:
                country_df = pd.DataFrame({"Country": df.loc[is_purchase, "Country"], "rev": line_rev.loc[is_purchase]})
                top_countries = country_df.groupby("Country", observed=True)["rev"].sum().sort_values(ascending=False).head(10)
                segments["revenue_by_country"] = [
                    {"country": str(k), "revenue": round(float(v), 2)} for k, v in top_countries.items()
                ]

            if "StockCode" in cols:
                prod_df = pd.DataFrame({
                    "StockCode": df.loc[is_purchase, "StockCode"].astype(str),
                    "Description": df.loc[is_purchase, "Description"].fillna("").astype(str) if "Description" in cols else "",
                    "rev": line_rev.loc[is_purchase],
                    "qty": qty.loc[is_purchase],
                })
                top_prods = prod_df.groupby("StockCode", observed=True).agg(
                    revenue=("rev", "sum"), units=("qty", "sum"), description=("Description", "first")
                ).sort_values("revenue", ascending=False).head(10)
                segments["top_products"] = [
                    {"stock_code": str(k), "description": str(r["description"]), "revenue": round(float(r["revenue"]), 2), "units": int(r["units"])}
                    for k, r in top_prods.iterrows()
                ]

        # Do NOT fabricate profit if cost is absent
        if not any("cost" in str(c).lower() for c in cols):
            kpis.append(self._kpi("ret_gross_margin", "Gross Profit / Margin", None, "%",
                                  "(Revenue - Cost) / Revenue", ["Price", "Cost"], "ratio",
                                  status="not_applicable",
                                  limitations="Cost column is unavailable in dataset; margin cannot be computed without fabricated assumptions."))

        return {"industry": "retail", "kpis": kpis, "segments": segments}

    def _supermarket_adapter(self, df: pd.DataFrame) -> dict[str, Any]:
        """Use the recorded transaction amounts; do not infer returns or cost."""
        amount = pd.to_numeric(df["total_amount"], errors="coerce")
        quantity = pd.to_numeric(df["quantity"], errors="coerce")
        kpis = [
            self._kpi("ret_sales", "Recorded Sales Revenue", amount.sum(min_count=1), "currency",
                      "SUM(total_amount)", ["total_amount"], "sum", limitations="Currency is not specified in the source."),
            self._kpi("ret_transactions", "Transactions", df["id"].nunique(), "rows", "COUNT(DISTINCT id)", ["id"], "count"),
            self._kpi("ret_avg_transaction", "Average Transaction Value", amount.mean(), "currency", "AVG(total_amount)", ["total_amount"], "mean"),
            self._kpi("ret_units", "Units Sold", quantity.sum(min_count=1), "units", "SUM(quantity)", ["quantity"], "sum"),
            self._kpi("ret_stores", "Stores", df["store"].nunique(), "stores", "COUNT(DISTINCT store)", ["store"], "count"),
            self._kpi("ret_products", "Products", df["product_id"].nunique(), "products", "COUNT(DISTINCT product_id)", ["product_id"], "count"),
            self._kpi("ret_gross_margin", "Gross Profit / Margin", None, "%", "(Revenue - Cost) / Revenue", ["total_amount"], "ratio",
                      status="not_applicable", limitations="The workbook has no observed cost column."),
            self._kpi("ret_cancellation_rate", "Cancellation Rate", None, "%", "Cancelled transactions / all transactions", ["id"], "rate",
                      status="not_applicable", limitations="No cancellation or return indicator is supplied."),
        ]
        segments: dict[str, Any] = {}
        for col in ("store", "product_name", "payment_method", "customer_type"):
            grouped = df.assign(_amount=amount).groupby(col, observed=True)["_amount"].sum(min_count=1).sort_values(ascending=False).head(10)
            segments[f"revenue_by_{col}"] = [{"segment": str(k), "revenue": round(float(v), 2)} for k, v in grouped.dropna().items()]
        return {"industry": "retail", "kpis": kpis, "segments": segments}

    def _banking_adapter(self, df: pd.DataFrame) -> dict[str, Any]:
        kpis: list[dict[str, Any]] = []
        segments: dict[str, Any] = {}
        cols = set(df.columns)

        if "y" in cols:
            conv_rate = float(df["y"].astype(str).str.lower().eq("yes").mean() * 100)
            kpis.append(self._kpi("bnk_conversion_rate", "Term Deposit Subscription Rate", conv_rate, "%",
                                  "COUNT(y == 'yes') / COUNT(*) * 100", ["y"], "rate"))
        if "balance" in cols:
            bal = pd.to_numeric(df["balance"], errors="coerce")
            kpis.extend([
                self._kpi("bnk_mean_balance", "Mean Account Balance", float(bal.mean()), "currency", "AVG(balance)", ["balance"], "mean"),
                self._kpi("bnk_median_balance", "Median Account Balance", float(bal.median()), "currency", "MEDIAN(balance)", ["balance"], "median"),
                self._kpi("bnk_negative_balance_rate", "Negative Balance Exposure Rate", float((bal < 0).mean() * 100), "%",
                          "COUNT(balance < 0) / COUNT(*) * 100", ["balance"], "rate"),
            ])
        if "default" in cols:
            def_rate = float(df["default"].astype(str).str.lower().eq("yes").mean() * 100)
            kpis.append(self._kpi("bnk_default_rate", "Credit Default Rate", def_rate, "%",
                                  "COUNT(default == 'yes') / COUNT(*) * 100", ["default"], "rate"))
        if "duration" in cols:
            dur = pd.to_numeric(df["duration"], errors="coerce")
            kpis.append(self._kpi("bnk_avg_call_duration", "Mean Contact Duration", float(dur.mean()), "seconds",
                                  "AVG(duration)", ["duration"], "mean",
                                  limitations="Call duration is known only after contact occurs (post-outcome leakage warning for pre-call models)."))
        if {"job", "y"}.issubset(cols):
            by_job = df.assign(_conv=df["y"].astype(str).str.lower().eq("yes")).groupby("job", observed=True).agg(
                customers=("_conv", "count"),
                conversion_pct=("_conv", lambda s: round(float(s.mean() * 100), 2)),
                avg_balance=("balance", "mean") if "balance" in cols else ("_conv", "count"),
            ).sort_values("conversion_pct", ascending=False)
            segments["conversion_by_job"] = [
                {"job": str(k), "customers": int(r["customers"]), "conversion_pct": float(r["conversion_pct"]),
                 "avg_balance": round(float(r["avg_balance"]), 2) if "balance" in cols else None}
                for k, r in by_job.iterrows()
            ]
        return {"industry": "banking", "kpis": kpis, "segments": segments}

    def _manufacturing_adapter(self, df: pd.DataFrame) -> dict[str, Any]:
        kpis: list[dict[str, Any]] = []
        segments: dict[str, Any] = {}
        cols = set(df.columns)

        if "Machine failure" in cols:
            mf = pd.to_numeric(df["Machine failure"], errors="coerce")
            fail_rate = float(mf.eq(1).mean() * 100)
            kpis.extend([
                self._kpi("mfg_failure_rate", "Overall Machine Failure Rate", fail_rate, "%",
                          "COUNT(Machine failure == 1) / COUNT(*) * 100", ["Machine failure"], "rate"),
                self._kpi("mfg_failure_count", "Total Failure Events", int(mf.eq(1).sum()), "events",
                          "SUM(Machine failure)", ["Machine failure"], "sum"),
            ])
        if {"Air temperature [K]", "Process temperature [K]"}.issubset(cols):
            temp_diff = pd.to_numeric(df["Process temperature [K]"], errors="coerce") - pd.to_numeric(df["Air temperature [K]"], errors="coerce")
            kpis.append(self._kpi("mfg_mean_temp_delta", "Mean Process-Air Temp Delta", float(temp_diff.mean()), "K",
                                  "AVG(Process temp - Air temp)", ["Process temperature [K]", "Air temperature [K]"], "mean"))
        if "Tool wear [min]" in cols:
            wear = pd.to_numeric(df["Tool wear [min]"], errors="coerce")
            kpis.append(self._kpi("mfg_p90_tool_wear", "P90 Tool Wear", float(wear.quantile(0.9)), "min",
                                  "PERCENTILE(Tool wear, 0.90)", ["Tool wear [min]"], "percentile"))
        if {"Rotational speed [rpm]", "Torque [Nm]"}.issubset(cols):
            # Mechanical power P = Torque * omega = Torque * 2*pi*rpm/60
            power_w = pd.to_numeric(df["Torque [Nm]"], errors="coerce") * pd.to_numeric(df["Rotational speed [rpm]"], errors="coerce") * (2 * np.pi / 60.0)
            kpis.append(self._kpi("mfg_mean_mechanical_power", "Mean Mechanical Power", float(power_w.mean()), "W",
                                  "AVG(Torque * 2 * pi * RPM / 60)", ["Torque [Nm]", "Rotational speed [rpm]"], "mean"))

        failure_modes = [c for c in ("TWF", "HDF", "PWF", "OSF", "RNF") if c in cols]
        if failure_modes:
            segments["failure_mode_breakdown"] = [
                {"mode": m, "count": int(pd.to_numeric(df[m], errors="coerce").eq(1).sum()),
                 "pct": round(float(pd.to_numeric(df[m], errors="coerce").eq(1).mean() * 100), 3)}
                for m in failure_modes
            ]
        if {"Type", "Machine failure"}.issubset(cols):
            by_type = df.groupby("Type", observed=True).agg(
                observations=("Machine failure", "count"),
                failures=("Machine failure", "sum"),
                failure_rate_pct=("Machine failure", lambda s: round(float(s.mean() * 100), 3)),
            )
            segments["performance_by_product_tier"] = [
                {"type": str(k), "observations": int(r["observations"]), "failures": int(r["failures"]), "failure_rate_pct": float(r["failure_rate_pct"])}
                for k, r in by_type.iterrows()
            ]
        return {"industry": "manufacturing", "kpis": kpis, "segments": segments}

    def _generic_adapter(self, df: pd.DataFrame) -> dict[str, Any]:
        kpis: list[dict[str, Any]] = [
            self._kpi("gen_row_count", "Total Records", len(df), "rows", "COUNT(*)", list(map(str, df.columns[:1])), "count"),
            self._kpi("gen_completeness", "Dataset Completeness", (1.0 - df.isna().sum().sum() / max(1, df.size)) * 100, "%",
                      "(1 - missing_cells / total_cells) * 100", list(map(str, df.columns)), "ratio"),
        ]
        num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2][:4]
        for c in num_cols:
            vals = pd.to_numeric(df[c], errors="coerce").dropna()
            if not vals.empty:
                kpis.append(self._kpi(f"gen_mean_{c}", f"Mean {c}", float(vals.mean()), "units", f"AVG({c})", [str(c)], "mean"))

        segments: dict[str, Any] = {}
        cat_cols = [c for c in df.columns if c not in num_cols and 2 <= df[c].nunique(dropna=True) <= 15]
        if cat_cols and num_cols:
            g_col, m_col = cat_cols[0], num_cols[0]
            grp = df.groupby(g_col, observed=True)[m_col].agg(["count", "mean", "sum"]).sort_values("count", ascending=False).head(10)
            segments[f"{m_col}_by_{g_col}"] = [
                {"segment": str(k), "count": int(r["count"]), "mean": round(float(r["mean"]), 4), "sum": round(float(r["sum"]), 4)}
                for k, r in grp.iterrows()
            ]
        return {"industry": "generic", "kpis": kpis, "segments": segments}

    def evaluate_custom_kpi(self, df: pd.DataFrame, kpi_def: dict[str, Any]) -> dict[str, Any]:
        """Evaluate a user-defined KPI formula safely over supported aggregations."""
        col = kpi_def.get("column")
        agg = kpi_def.get("aggregation", "mean")
        name = kpi_def.get("name", f"Custom {agg}({col})")
        kpi_id = kpi_def.get("id", f"custom_{col}_{agg}")
        if not col or col not in df.columns:
            return self._kpi(kpi_id, name, None, kpi_def.get("unit", "units"), f"{agg}({col})", [str(col)], agg, status="not_applicable", limitations="Source column missing.")
        s = pd.to_numeric(df[col], errors="coerce").dropna()
        if s.empty:
            return self._kpi(kpi_id, name, None, kpi_def.get("unit", "units"), f"{agg}({col})", [col], agg, status="not_applicable", limitations="No numeric values.")
        agg_map = {"sum": s.sum(), "mean": s.mean(), "median": s.median(), "min": s.min(), "max": s.max(), "count": len(s)}
        val = float(agg_map.get(agg, s.mean()))
        return self._kpi(kpi_id, name, val, kpi_def.get("unit", "units"), f"{agg.upper()}({col})", [col], agg)

    def analyze(
        self,
        df: pd.DataFrame,
        *,
        industry: str = "generic",
        custom_kpis: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        if df.empty:
            raise ValueError("Cannot compute business KPIs on an empty dataset.")
        adapters = {
            "retail": self._retail_adapter,
            "banking": self._banking_adapter,
            "manufacturing": self._manufacturing_adapter,
            "generic": self._generic_adapter,
        }
        adapter = adapters.get(industry, self._generic_adapter)
        out = adapter(df)
        if custom_kpis:
            for cdef in custom_kpis:
                out["kpis"].append(self.evaluate_custom_kpi(df, cdef))
        out["status"] = "completed"
        out["disclaimer"] = "Every KPI exposes its exact formula, source columns, filters, and analytical limitations. Unsupported metrics are marked not_applicable."
        return out
