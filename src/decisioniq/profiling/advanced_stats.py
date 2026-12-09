"""Advanced statistical intelligence: hypothesis tests, effect sizes, bootstrap CIs, and robust stats."""

from __future__ import annotations

import warnings
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats


class AdvancedStatisticsEngine:
    """Perform assumption-checked hypothesis testing, bootstrap CIs, and robust statistics."""

    def __init__(self, random_seed: int = 42, bootstrap_iterations: int = 400):
        self.random_seed = random_seed
        self.bootstrap_iterations = bootstrap_iterations

    @staticmethod
    def _safe(val: float | int | None) -> float | None:
        if val is None:
            return None
        f = float(val)
        return f if np.isfinite(f) else None

    def bootstrap_ci(
        self,
        values: np.ndarray,
        stat: str = "mean",
        confidence: float = 0.95,
    ) -> dict[str, Any]:
        """Compute percentile bootstrap confidence interval for mean or median."""
        n = len(values)
        if n < 5 or np.unique(values).size < 2:
            return {"status": "insufficient_data", "lower": None, "upper": None}

        rng = np.random.default_rng(self.random_seed)
        fn = np.mean if stat == "mean" else np.median
        # Subsample huge arrays to keep CPU execution responsive while preserving precision
        sample_arr = values if n <= 20_000 else rng.choice(values, size=20_000, replace=False)
        m = len(sample_arr)
        boot = np.empty(self.bootstrap_iterations, dtype=float)
        for i in range(self.bootstrap_iterations):
            idx = rng.integers(0, m, size=m)
            boot[i] = fn(sample_arr[idx])
        alpha = (1.0 - confidence) / 2.0
        lo, hi = np.quantile(boot, [alpha, 1.0 - alpha])
        return {
            "status": "computed",
            "statistic": stat,
            "confidence_level": confidence,
            "point_estimate": round(float(fn(values)), 6),
            "lower": round(float(lo), 6),
            "upper": round(float(hi), 6),
            "iterations": self.bootstrap_iterations,
        }

    def robust_summary(self, series: pd.Series) -> dict[str, Any]:
        """Compute trimmed mean, Winsorized std, MAD, IQR, and normality assessment."""
        vals = pd.to_numeric(series, errors="coerce").replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
        n = len(vals)
        if n < 4:
            return {"column_name": str(series.name), "status": "insufficient_data", "valid_count": n}

        trimmed_mean = float(stats.trim_mean(vals, 0.1))
        wins = stats.mstats.winsorize(vals, limits=[0.05, 0.05])
        wins_std = float(np.std(np.asarray(wins, dtype=float), ddof=1)) if n > 1 else 0.0
        med = float(np.median(vals))
        mad = float(np.median(np.abs(vals - med)))
        q1, q3 = np.quantile(vals, [0.25, 0.75])

        norm_test = None
        if n >= 8 and np.unique(vals).size >= 2:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                if n <= 5000:
                    st, pv = stats.shapiro(vals)
                    norm_test = {"method": "shapiro_wilk", "statistic": self._safe(st), "p_value": self._safe(pv)}
                else:
                    st, pv = stats.normaltest(vals)
                    norm_test = {"method": "dagostino_pearson", "statistic": self._safe(st), "p_value": self._safe(pv)}

        return {
            "column_name": str(series.name),
            "status": "computed",
            "valid_count": n,
            "trimmed_mean_10pct": round(trimmed_mean, 6),
            "winsorized_std_5pct": round(wins_std, 6),
            "median": round(med, 6),
            "mad": round(mad, 6),
            "iqr": round(float(q3 - q1), 6),
            "mean_ci_95": self.bootstrap_ci(vals, stat="mean"),
            "median_ci_95": self.bootstrap_ci(vals, stat="median"),
            "normality": norm_test,
        }

    def compare_groups(
        self,
        df: pd.DataFrame,
        numeric_col: str,
        group_col: str,
        max_groups: int = 8,
    ) -> dict[str, Any]:
        """Automatically select and run parametric or non-parametric group comparison with effect size."""
        if numeric_col not in df.columns or group_col not in df.columns:
            return {"status": "not_applicable", "reason": "missing_columns"}

        sub = df[[numeric_col, group_col]].dropna()
        sub[numeric_col] = pd.to_numeric(sub[numeric_col], errors="coerce")
        sub = sub.replace([np.inf, -np.inf], np.nan).dropna()
        if len(sub) < 10:
            return {"status": "insufficient_data", "numeric_column": numeric_col, "group_column": group_col}

        counts = sub[group_col].astype(str).value_counts()
        eligible_groups = [g for g, c in counts.items() if c >= 3][:max_groups]
        if len(eligible_groups) < 2:
            return {"status": "insufficient_data", "reason": "fewer_than_two_eligible_groups"}

        sub = sub[sub[group_col].astype(str).isin(eligible_groups)]
        arrays = [sub.loc[sub[group_col].astype(str) == g, numeric_col].to_numpy(dtype=float) for g in eligible_groups]
        group_stats = [
            {
                "group": g,
                "n": int(len(arr)),
                "mean": round(float(np.mean(arr)), 4),
                "std": round(float(np.std(arr, ddof=1)), 4) if len(arr) > 1 else 0.0,
                "median": round(float(np.median(arr)), 4),
                "iqr": round(float(np.quantile(arr, 0.75) - np.quantile(arr, 0.25)), 4),
            }
            for g, arr in zip(eligible_groups, arrays)
        ]

        # Check normality (if sample <= 5000 per group) and variance homogeneity (Levene)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            _, lev_p = stats.levene(*arrays)
            normal_flags = []
            for arr in arrays:
                if len(arr) >= 8 and np.unique(arr).size >= 2:
                    sample_a = arr[:5000] if len(arr) > 5000 else arr
                    _, p_norm = stats.shapiro(sample_a)
                    normal_flags.append(p_norm >= 0.05)
                else:
                    normal_flags.append(False)

        parametric_ok = all(normal_flags) and len(normal_flags) == len(arrays)

        if len(arrays) == 2:
            a, b = arrays
            if parametric_ok:
                equal_var = bool(lev_p >= 0.05)
                method = "student_t_test" if equal_var else "welch_t_test"
                stat_val, p_val = stats.ttest_ind(a, b, equal_var=equal_var)
                pooled_sd = np.sqrt(((len(a) - 1) * np.var(a, ddof=1) + (len(b) - 1) * np.var(b, ddof=1)) / max(1, len(a) + len(b) - 2))
                cohens_d = (np.mean(a) - np.mean(b)) / pooled_sd if pooled_sd > 0 else 0.0
                effect = {"metric": "cohens_d", "value": round(float(cohens_d), 4)}
            else:
                method = "mann_whitney_u"
                stat_val, p_val = stats.mannwhitneyu(a, b, alternative="two-sided")
                # Rank-biserial correlation
                rb = 1.0 - (2.0 * float(stat_val)) / (len(a) * len(b))
                effect = {"metric": "rank_biserial_r", "value": round(float(rb), 4)}
        else:
            if parametric_ok and lev_p >= 0.05:
                method = "one_way_anova"
                stat_val, p_val = stats.f_oneway(*arrays)
                grand_mean = float(np.mean(np.concatenate(arrays)))
                ss_between = sum(len(arr) * (float(np.mean(arr)) - grand_mean) ** 2 for arr in arrays)
                ss_total = sum(float(np.sum((arr - grand_mean) ** 2)) for arr in arrays)
                eta_sq = ss_between / ss_total if ss_total > 0 else 0.0
                effect = {"metric": "eta_squared", "value": round(float(eta_sq), 4)}
            else:
                method = "kruskal_wallis"
                stat_val, p_val = stats.kruskal(*arrays)
                n_tot = sum(len(arr) for arr in arrays)
                eps_sq = max(0.0, (float(stat_val) - len(arrays) + 1) / max(1, n_tot - len(arrays)))
                effect = {"metric": "epsilon_squared", "value": round(float(eps_sq), 4)}

        stat_safe = self._safe(stat_val)
        p_safe = self._safe(p_val)
        sig = bool(p_safe is not None and p_safe < 0.05)

        return {
            "status": "completed",
            "numeric_column": numeric_col,
            "group_column": group_col,
            "method": method,
            "sample_size": int(len(sub)),
            "group_count": len(arrays),
            "assumptions": {
                "normality_satisfied": parametric_ok,
                "levene_p_value": self._safe(lev_p),
                "equal_variance_satisfied": bool(lev_p >= 0.05) if np.isfinite(lev_p) else False,
            },
            "test_statistic": round(stat_safe, 4) if stat_safe is not None else None,
            "p_value": round(p_safe, 6) if p_safe is not None else None,
            "statistically_significant": sig,
            "effect_size": effect,
            "groups": group_stats,
            "plain_language_interpretation": (
                f"{method.replace('_', ' ').title()} across {len(arrays)} groups of '{group_col}' on '{numeric_col}' "
                f"({'statistically significant' if sig else 'no statistically significant difference'} at alpha=0.05; "
                f"{effect['metric']}={effect['value']})."
            ),
            "limitations": (
                "Large sample sizes can yield tiny p-values for negligible practical differences; inspect effect size and group medians. "
                "Group differences are observational associations, not causal proof."
            ),
        }

    def analyze(self, df: pd.DataFrame, max_numeric: int = 12, max_categorical: int = 5) -> dict[str, Any]:
        """Compute robust statistics, bootstrap CIs, categorical frequencies, and top group comparisons."""
        if df.empty:
            raise ValueError("Cannot run statistical intelligence on an empty dataset.")

        num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2][:max_numeric]
        robust_profiles = [self.robust_summary(df[c]) for c in num_cols]

        cat_cols = [
            c for c in df.columns
            if c not in num_cols and 2 <= df[c].nunique(dropna=True) <= 20
        ][:max_categorical]

        categorical_frequencies = []
        for c in cat_cols:
            vc = df[c].dropna().astype(str).value_counts()
            total = int(vc.sum())
            probs = vc.to_numpy(dtype=float) / max(1, total)
            entropy = float(-np.sum(probs * np.log2(np.maximum(probs, 1e-12))))
            categorical_frequencies.append(
                {
                    "column_name": str(c),
                    "valid_count": total,
                    "distinct_count": int(len(vc)),
                    "shannon_entropy_bits": round(entropy, 4),
                    "top_categories": [
                        {"value": str(k), "count": int(v), "percentage": round(v / max(1, total) * 100, 2)}
                        for k, v in vc.head(10).items()
                    ],
                }
            )

        group_comparisons = []
        for g_col in cat_cols[:3]:
            for n_col in num_cols[:4]:
                res = self.compare_groups(df, str(n_col), str(g_col))
                if res.get("status") == "completed":
                    group_comparisons.append(res)

        return {
            "status": "completed" if (robust_profiles or categorical_frequencies) else "not_applicable",
            "robust_numerical_summaries": robust_profiles,
            "categorical_frequencies": categorical_frequencies,
            "group_comparisons": group_comparisons,
            "limitations": "Observational statistical tests assess association and distributional differences, never causation.",
        }
