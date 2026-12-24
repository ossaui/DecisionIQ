"""Prescriptive analytics, constrained optimization, Monte Carlo simulation, and decision trust gates."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import linprog, minimize

from decisioniq.utils.retail import is_supermarket_schema


class DecisionStudioEngine:
    """What-if analysis, constrained optimization, Monte Carlo simulation, and robustness evaluation."""

    def __init__(self, random_seed: int = 42):
        self.random_seed = random_seed

    @staticmethod
    def _supported_scenarios(df: pd.DataFrame, industry: str) -> list[dict[str, Any]]:
        cols = set(df.columns)
        scenarios: list[dict[str, Any]] = []
        if is_supermarket_schema(df):
            scenarios.append({
                "scenario_type": "supermarket_demand_price",
                "title": "Supermarket Demand & Pricing Simulation",
                "supported": True,
                "required_columns": ["quantity", "unit_price", "total_amount"],
                "description": "Evaluate demand and pricing shifts using observed transaction revenue and an explicit assumed cost ratio.",
            })
        elif {"Quantity", "Price"}.issubset(cols):
            scenarios.append({
                "scenario_type": "retail_demand_margin_price",
                "title": "Demand, Pricing & Return-Reduction Simulation",
                "supported": True,
                "required_columns": ["Quantity", "Price"],
                "description": "Evaluate impact of demand shifts, unit price adjustments, and return/cancellation reduction on net revenue.",
            })
        if industry == "banking" or {"balance", "y"}.issubset(cols):
            scenarios.append({
                "scenario_type": "banking_campaign_threshold",
                "title": "Campaign Targeting & Outreach Budget Allocation",
                "supported": True,
                "required_columns": ["balance", "y"],
                "description": "Optimize outreach call volume, contact cost, and conversion value across customer segments.",
            })
        if industry == "manufacturing" or {"Machine failure", "Torque [Nm]"}.issubset(cols):
            scenarios.append({
                "scenario_type": "manufacturing_maintenance_policy",
                "title": "Preventive Maintenance vs Downtime Cost Trade-off",
                "supported": True,
                "required_columns": ["Machine failure"],
                "description": "Compare inspection intervals, preventive replacement cost, and unplanned failure exposure.",
            })

        num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2]
        if num_cols:
            scenarios.append({
                "scenario_type": "generic_budget_allocation",
                "title": "Constrained Resource / Budget Allocation (LP)",
                "supported": True,
                "required_columns": [str(num_cols[0])],
                "description": "Allocate limited budget/capacity across segments using linear programming to maximize expected objective.",
            })
        return scenarios

    def simulate_what_if(
        self,
        df: pd.DataFrame,
        *,
        industry: str = "generic",
        scenario_type: str | None = None,
        demand_change_pct: float = 0.0,
        cost_change_pct: float = 0.0,
        price_change_pct: float = 0.0,
        return_reduction_pct: float = 0.0,
        budget_limit: float = 100_000.0,
        unit_cost_ratio: float = 0.65,
        risk_tolerance: float = 0.1,
        mc_trials: int = 2000,
    ) -> dict[str, Any]:
        """Run deterministic what-if + Monte Carlo uncertainty propagation + sensitivity tornado."""
        if df.empty:
            return {"status": "not_applicable", "reason": "Empty dataset."}

        supported = self._supported_scenarios(df, industry)
        if not supported:
            return {"status": "not_applicable", "reason": "Dataset lacks numeric columns required for scenario simulation.", "supported_scenarios": []}

        chosen_type = scenario_type or supported[0]["scenario_type"]
        rng = np.random.default_rng(self.random_seed)

        # Compute data-grounded baseline from actual columns
        if chosen_type == "retail_demand_margin_price" and {"Quantity", "Price"}.issubset(df.columns):
            qty = pd.to_numeric(df["Quantity"], errors="coerce").fillna(0.0)
            price = pd.to_numeric(df["Price"], errors="coerce").fillna(0.0)
            inv = df["Invoice"].astype(str) if "Invoice" in df.columns else pd.Series([""] * len(df))
            is_cancel = inv.str.startswith("C")
            is_bad = inv.str.startswith("A") | (price < 0)
            purchase_mask = (qty > 0) & (price > 0) & ~is_cancel & ~is_bad

            base_gross = float((qty[purchase_mask] * price[purchase_mask]).sum())
            base_returns = float(abs((qty[is_cancel] * price[is_cancel]).sum()))
            base_net_rev = base_gross - base_returns
            base_cost = base_gross * unit_cost_ratio
            base_outcome = base_net_rev - base_cost

            def eval_fn(d_pct: float, p_pct: float, c_pct: float, r_pct: float) -> float:
                new_gross = base_gross * (1.0 + d_pct / 100.0) * (1.0 + p_pct / 100.0)
                new_ret = base_returns * max(0.0, 1.0 - r_pct / 100.0) * (1.0 + d_pct / 100.0)
                new_cost = base_cost * (1.0 + d_pct / 100.0) * (1.0 + c_pct / 100.0)
                return (new_gross - new_ret) - new_cost

            metric_name = "Estimated Net Contribution (Assumed Cost Ratio)"
            assumptions = [
                f"Assumes baseline variable cost ratio = {unit_cost_ratio * 100:.1f}% of gross sales (not observed in dataset).",
                "Assumes constant price elasticity unless demand shift is specified explicitly.",
            ]
        elif chosen_type == "supermarket_demand_price" and is_supermarket_schema(df):
            base_sales = float(pd.to_numeric(df["total_amount"], errors="coerce").sum())
            base_cost = base_sales * unit_cost_ratio
            base_outcome = base_sales - base_cost

            def eval_fn(d_pct: float, p_pct: float, c_pct: float, r_pct: float) -> float:
                volume = 1.0 + d_pct / 100.0
                return base_sales * volume * (1.0 + p_pct / 100.0) - base_cost * volume * (1.0 + c_pct / 100.0)

            metric_name = "Estimated Supermarket Contribution (Assumed Cost Ratio)"
            assumptions = [
                f"Observed recorded transaction revenue is {base_sales:,.2f}; currency is unspecified.",
                f"Assumes variable cost equals {unit_cost_ratio * 100:.1f}% of sales; cost is not supplied.",
                "Return/risk reduction has no effect because the workbook has no return or cancellation indicator.",
            ]
        elif chosen_type == "manufacturing_maintenance_policy" and "Machine failure" in df.columns:
            n_obs = len(df)
            n_fail = int(pd.to_numeric(df["Machine failure"], errors="coerce").eq(1).sum())
            unplanned_fail_cost = 15_000.0
            preventive_cost = 450.0
            base_inspections = max(1, n_obs // 20)
            base_outcome = -(n_fail * unplanned_fail_cost + base_inspections * preventive_cost)

            def eval_fn(d_pct: float, p_pct: float, c_pct: float, r_pct: float) -> float:
                # r_pct = failure reduction %, d_pct = production volume shift %, c_pct = maintenance cost shift %
                adj_fails = n_fail * (1.0 + d_pct / 100.0) * max(0.1, 1.0 - r_pct / 100.0)
                insp_factor = 1.0 + max(0.0, r_pct / 100.0) * 1.5
                total_cost = adj_fails * unplanned_fail_cost + base_inspections * insp_factor * preventive_cost * (1.0 + c_pct / 100.0)
                return -total_cost

            metric_name = "Estimated Operating Cost (Negative = Cost)"
            assumptions = [
                f"Assumes unplanned failure cost = ${unplanned_fail_cost:,.0f} and preventive inspection = ${preventive_cost:,.0f}.",
                "Simulated cost savings depend on maintenance effectiveness assumptions.",
            ]
        elif chosen_type == "banking_campaign_threshold" and {"y"}.issubset(df.columns):
            n_obs = len(df)
            n_conv = int(df["y"].astype(str).str.lower().eq("yes").sum())
            value_per_conv = 250.0
            cost_per_call = 12.0
            base_outcome = n_conv * value_per_conv - n_obs * cost_per_call

            def eval_fn(d_pct: float, p_pct: float, c_pct: float, r_pct: float) -> float:
                # d_pct = targeting reach %, r_pct = conversion lift %, c_pct = contact cost change %
                calls = n_obs * max(0.1, 1.0 + d_pct / 100.0)
                convs = n_conv * max(0.1, 1.0 + d_pct / 100.0) * (1.0 + r_pct / 100.0)
                return convs * value_per_conv * (1.0 + p_pct / 100.0) - calls * cost_per_call * (1.0 + c_pct / 100.0)

            metric_name = "Estimated Campaign Net Value"
            assumptions = [
                f"Assumes value per conversion = ${value_per_conv:,.0f} and outreach cost per contact = ${cost_per_call:,.2f}.",
            ]
        else:
            num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2]
            col = str(num_cols[0])
            base_sum = float(pd.to_numeric(df[col], errors="coerce").dropna().sum())
            base_outcome = base_sum * (1.0 - unit_cost_ratio)

            def eval_fn(d_pct: float, p_pct: float, c_pct: float, r_pct: float) -> float:
                rev = base_sum * (1.0 + d_pct / 100.0) * (1.0 + p_pct / 100.0)
                cost = base_sum * unit_cost_ratio * (1.0 + c_pct / 100.0)
                return rev - cost

            metric_name = f"Estimated Net Objective ({col})"
            assumptions = [f"Anchored to observed sum({col})={base_sum:,.2f} with assumed cost ratio={unit_cost_ratio:.2f}."]

        proposed_outcome = eval_fn(demand_change_pct, price_change_pct, cost_change_pct, return_reduction_pct)
        improvement = proposed_outcome - base_outcome
        improvement_pct = round(improvement / abs(base_outcome) * 100, 2) if base_outcome != 0 else None

        # Monte Carlo uncertainty propagation (normal jitter on levers: sigma = 4pp)
        d_sim = rng.normal(demand_change_pct, 4.0, mc_trials)
        p_sim = rng.normal(price_change_pct, 2.5, mc_trials)
        c_sim = rng.normal(cost_change_pct, 3.5, mc_trials)
        r_sim = rng.normal(return_reduction_pct, 3.0, mc_trials)
        mc_vals = np.array([eval_fn(float(d), float(p), float(c), float(r)) for d, p, c, r in zip(d_sim, p_sim, c_sim, r_sim)], dtype=float)
        prob_better_than_baseline = round(float((mc_vals > base_outcome).mean() * 100), 2)

        # Sensitivity tornado (+/- 10 percentage points around proposed scenario)
        levers = [
            ("Demand / Volume", demand_change_pct, lambda v: eval_fn(v, price_change_pct, cost_change_pct, return_reduction_pct)),
            ("Price / Unit Value", price_change_pct, lambda v: eval_fn(demand_change_pct, v, cost_change_pct, return_reduction_pct)),
            ("Operating Cost", cost_change_pct, lambda v: eval_fn(demand_change_pct, price_change_pct, v, return_reduction_pct)),
            ("Return / Failure Reduction", return_reduction_pct, lambda v: eval_fn(demand_change_pct, price_change_pct, cost_change_pct, v)),
        ]
        sensitivity = []
        for label, center, fn in levers:
            low_o = fn(center - 10.0)
            high_o = fn(center + 10.0)
            sensitivity.append({
                "lever": label,
                "low_minus_10pp": round(float(low_o), 2),
                "high_plus_10pp": round(float(high_o), 2),
                "swing": round(abs(float(high_o - low_o)), 2),
            })
        sensitivity.sort(key=lambda s: s["swing"], reverse=True)

        return {
            "status": "completed",
            "scenario_type": chosen_type,
            "metric_name": metric_name,
            "supported_scenarios": supported,
            "inputs": {
                "demand_change_pct": demand_change_pct,
                "price_change_pct": price_change_pct,
                "cost_change_pct": cost_change_pct,
                "return_reduction_pct": return_reduction_pct,
                "budget_limit": budget_limit,
                "risk_tolerance": risk_tolerance,
            },
            "baseline_outcome": round(float(base_outcome), 2),
            "proposed_outcome": round(float(proposed_outcome), 2),
            "estimated_improvement": round(float(improvement), 2),
            "estimated_improvement_pct": improvement_pct,
            "uncertainty_monte_carlo": {
                "trials": mc_trials,
                "mean": round(float(np.mean(mc_vals)), 2),
                "p05": round(float(np.quantile(mc_vals, 0.05)), 2),
                "p50": round(float(np.quantile(mc_vals, 0.50)), 2),
                "p95": round(float(np.quantile(mc_vals, 0.95)), 2),
                "prob_beat_baseline_pct": prob_better_than_baseline,
            },
            "sensitivity_tornado": sensitivity,
            "assumptions": assumptions,
            "disclaimer": (
                "All scenario improvements and Monte Carlo intervals are simulated projections conditioned on explicit assumptions, "
                "never realized business impact."
            ),
        }

    def optimize_allocation(
        self,
        df: pd.DataFrame,
        *,
        group_col: str | None = None,
        value_col: str | None = None,
        total_budget: float = 100_000.0,
        max_share_per_segment: float = 0.45,
        min_share_per_segment: float = 0.05,
    ) -> dict[str, Any]:
        """Solve constrained resource allocation across segments using Linear Programming (scipy.optimize.linprog)."""
        if df.empty:
            return {"status": "not_applicable", "reason": "Empty dataset."}

        num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2]
        cat_cols = [c for c in df.columns if c not in num_cols and 2 <= df[c].nunique(dropna=True) <= 15]
        g_col = group_col if (group_col and group_col in df.columns) else (str(cat_cols[0]) if cat_cols else None)
        v_col = value_col if (value_col and value_col in df.columns) else (str(num_cols[0]) if num_cols else None)

        if not g_col or not v_col:
            return {
                "status": "not_applicable",
                "reason": "Constrained segment optimization requires at least 1 categorical segment column and 1 numeric value column.",
            }

        grp = df.groupby(g_col, observed=True)[v_col].agg(["count", "mean", "std"]).dropna().reset_index()
        grp = grp[grp["count"] >= 5].sort_values("mean", ascending=False).head(8)
        n_seg = len(grp)
        if n_seg < 2:
            return {"status": "insufficient_data", "reason": "Fewer than 2 segments with >=5 observations."}

        # Expected return per unit budget = normalized segment mean; risk = coefficient of variation
        means = grp["mean"].to_numpy(dtype=float)
        stds = grp["std"].fillna(0.0).to_numpy(dtype=float)
        # Positive return score shifted if negative values exist
        shift = abs(min(0.0, float(means.min()))) + 1.0
        eff_return = (means + shift) / max(1e-9, float((means + shift).mean()))
        risk_penalty = stds / np.maximum(1.0, np.abs(means))

        # Maximize sum((eff_return - 0.15 * risk_penalty) * x_i) -> minimize negative
        c = -(eff_return - 0.15 * risk_penalty)
        A_ub = [np.ones(n_seg)]
        b_ub = [total_budget]
        lo = total_budget * min(min_share_per_segment, 0.9 / n_seg)
        hi = total_budget * max(max_share_per_segment, 1.1 / n_seg)
        bounds = [(lo, hi) for _ in range(n_seg)]

        res = linprog(c, A_ub=A_ub, b_ub=b_ub, bounds=bounds, method="highs")
        if not res.success:
            return {"status": "failed", "reason": res.message}

        allocations = []
        equal_alloc = total_budget / n_seg
        baseline_obj = float(np.sum((-c) * equal_alloc))
        opt_obj = float(-res.fun)
        for idx, row in grp.reset_index(drop=True).iterrows():
            amt = float(res.x[idx])
            allocations.append({
                "segment": str(row[g_col]),
                "observations": int(row["count"]),
                "observed_mean": round(float(row["mean"]), 4),
                "recommended_budget": round(amt, 2),
                "budget_share_pct": round(amt / total_budget * 100, 2),
                "baseline_equal_budget": round(equal_alloc, 2),
            })

        return {
            "status": "completed",
            "method": "linear_programming_highs",
            "group_column": g_col,
            "value_column": v_col,
            "total_budget": total_budget,
            "constraints": {
                "min_share_per_segment": min_share_per_segment,
                "max_share_per_segment": max_share_per_segment,
                "budget_cap": total_budget,
            },
            "baseline_equal_score": round(baseline_obj, 2),
            "optimized_score": round(opt_obj, 2),
            "estimated_lift_pct": round((opt_obj - baseline_obj) / max(1e-9, abs(baseline_obj)) * 100, 2),
            "allocations": allocations,
            "disclaimer": "Optimal allocation reflects historical segment mean/volatility trade-off under configured constraints.",
        }

    def evaluate_reliability_and_trust(
        self,
        df: pd.DataFrame,
        *,
        quality_report: dict[str, Any] | None = None,
        drift_report: dict[str, Any] | None = None,
        ml_report: dict[str, Any] | None = None,
        scenario_report: dict[str, Any] | None = None,
        min_quality_score: float = 80.0,
        max_missing_pct: float = 15.0,
    ) -> dict[str, Any]:
        """Evaluate decision robustness under perturbation and check DecisionIQ Trust Gates."""
        rng = np.random.default_rng(self.random_seed)
        # Check Trust Gates
        q_score = (quality_report or {}).get("overall_measured_quality_score")
        miss_pct = float(df.isna().mean().mean() * 100) if not df.empty else 100.0
        schema_drifted = bool((drift_report or {}).get("schema_drifted", False))
        high_drift_cols = int((drift_report or {}).get("drift_summary", {}).get("high_drift_columns", 0))

        ml_status = (ml_report or {}).get("status")
        ml_score = None
        if ml_status == "completed" and ml_report.get("leaderboard"):
            ml_score = ml_report["leaderboard"][0].get("selection_score")

        # Perturbation stability test on top numeric column / scenario outcome
        stability_score = 100.0
        perturbation_tests: list[dict[str, Any]] = []
        num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2]
        if num_cols:
            target_s = pd.to_numeric(df[num_cols[0]], errors="coerce").dropna().to_numpy(dtype=float)
            if len(target_s) >= 20:
                base_mean = float(np.mean(target_s))
                # 1. Inject 5% random missingness
                keep = rng.random(len(target_s)) > 0.05
                miss_shift = abs(float(np.mean(target_s[keep])) - base_mean) / max(1e-9, abs(base_mean)) * 100
                # 2. Inject 5% Gaussian measurement noise
                noisy = target_s + rng.normal(0, 0.05 * max(1e-9, float(np.std(target_s))), len(target_s))
                noise_shift = abs(float(np.mean(noisy)) - base_mean) / max(1e-9, abs(base_mean)) * 100
                # 3. Duplicate 5% rows
                dup_idx = rng.integers(0, len(target_s), size=max(1, len(target_s) // 20))
                duped = np.concatenate([target_s, target_s[dup_idx]])
                dup_shift = abs(float(np.mean(duped)) - base_mean) / max(1e-9, abs(base_mean)) * 100

                max_shift = max(miss_shift, noise_shift, dup_shift)
                stability_score = round(max(0.0, 100.0 - max_shift * 2.0), 2)
                perturbation_tests = [
                    {"perturbation": "5% additional missingness", "metric_shift_pct": round(miss_shift, 3), "stable": miss_shift < 5.0},
                    {"perturbation": "5% measurement noise", "metric_shift_pct": round(noise_shift, 3), "stable": noise_shift < 5.0},
                    {"perturbation": "5% duplicate record injection", "metric_shift_pct": round(dup_shift, 3), "stable": dup_shift < 5.0},
                ]

        gates = [
            {
                "gate": "data_quality_gate",
                "threshold": f">= {min_quality_score}%",
                "observed": f"{q_score:.2f}%" if q_score is not None else "Not evaluated",
                "status": "passed" if (q_score is not None and q_score >= min_quality_score) else ("warning" if q_score is None else "failed"),
            },
            {
                "gate": "completeness_gate",
                "threshold": f"missing <= {max_missing_pct}%",
                "observed": f"{miss_pct:.2f}%",
                "status": "passed" if miss_pct <= max_missing_pct else "failed",
            },
            {
                "gate": "schema_and_drift_gate",
                "threshold": "0 schema breaks, 0 high-drift features",
                "observed": f"schema_drifted={schema_drifted}, high_drift={high_drift_cols}",
                "status": "passed" if (not schema_drifted and high_drift_cols == 0) else "warning",
            },
            {
                "gate": "model_confidence_gate",
                "threshold": "selection_score >= 0.40 (when ML evaluated)",
                "observed": f"{ml_score:.3f}" if ml_score is not None else "No ML model run",
                "status": "passed" if (ml_score is not None and ml_score >= 0.4) else ("warning" if ml_score is None else "failed"),
            },
            {
                "gate": "decision_stability_gate",
                "threshold": "stability >= 85.0",
                "observed": f"{stability_score:.1f}/100",
                "status": "passed" if stability_score >= 85.0 else "warning",
            },
        ]

        failed_cnt = sum(1 for g in gates if g["status"] == "failed")
        warn_cnt = sum(1 for g in gates if g["status"] == "warning")
        trust_status = "blocked" if failed_cnt > 0 else ("caution" if warn_cnt > 0 else "trusted")

        return {
            "status": "completed",
            "trust_status": trust_status,
            "recommendation_stability_score": stability_score,
            "gates": gates,
            "perturbation_tests": perturbation_tests,
            "evidence_sufficient": failed_cnt == 0,
            "guidance": (
                "All trust gates passed; evidence supports scenario execution."
                if trust_status == "trusted"
                else "Review failed or warning gates before committing operational changes."
            ),
        }
