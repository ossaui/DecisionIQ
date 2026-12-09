"""Relationship & feature intelligence: mutual information, num-cat associations, redundancy, leakage, and network."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.feature_selection import mutual_info_classif, mutual_info_regression

from decisioniq.profiling.advanced_stats import AdvancedStatisticsEngine
from decisioniq.profiling.relationships import RelationshipProfiler


class FeatureIntelligenceEngine:
    """Extend relationship profiling with mutual information, num-cat links, leakage, and feature network."""

    def __init__(self, correlation_threshold: float = 0.8, random_seed: int = 42):
        self.correlation_threshold = correlation_threshold
        self.random_seed = random_seed

    def analyze(
        self,
        df: pd.DataFrame,
        target_column: str | None = None,
        excluded_columns: list[str] | None = None,
    ) -> dict[str, Any]:
        if df.empty:
            raise ValueError("Cannot analyze feature intelligence on an empty dataset.")

        excluded = set(excluded_columns or [])
        rel_profiler = RelationshipProfiler({"excluded_columns": list(excluded), "correlation_threshold": self.correlation_threshold})
        base_rel = rel_profiler.profile(df)

        adv = AdvancedStatisticsEngine(random_seed=self.random_seed)
        num_cols = [c for c in base_rel["numeric_columns"] if c in df.columns]
        cat_cols = [c for c in base_rel["categorical_columns"] if c in df.columns]

        # Numeric-categorical associations (ANOVA / Kruskal + effect size)
        num_cat_links: list[dict[str, Any]] = []
        for c_col in cat_cols[:5]:
            for n_col in num_cols[:8]:
                comp = adv.compare_groups(df, n_col, c_col)
                if comp.get("status") == "completed":
                    num_cat_links.append(
                        {
                            "numeric_column": n_col,
                            "categorical_column": c_col,
                            "method": comp["method"],
                            "p_value": comp["p_value"],
                            "statistically_significant": comp["statistically_significant"],
                            "effect_size": comp["effect_size"],
                        }
                    )

        # Redundant feature groups from high Pearson/Spearman pairs
        high_pairs = [
            r for r in base_rel["numeric_relationships"]
            if r["method"] == "pearson" and abs(r["coefficient"]) >= self.correlation_threshold
        ]
        adjacency: dict[str, set[str]] = {}
        for r in high_pairs:
            a, b = r["column_a"], r["column_b"]
            adjacency.setdefault(a, set()).add(b)
            adjacency.setdefault(b, set()).add(a)

        visited: set[str] = set()
        redundant_groups: list[list[str]] = []
        for node in adjacency:
            if node in visited:
                continue
            comp_nodes: list[str] = []
            stack = [node]
            while stack:
                cur = stack.pop()
                if cur in visited:
                    continue
                visited.add(cur)
                comp_nodes.append(cur)
                stack.extend(adjacency.get(cur, set()) - visited)
            if len(comp_nodes) >= 2:
                redundant_groups.append(sorted(comp_nodes))

        # Mutual information & target leakage screening when target is specified
        mutual_info_ranking: list[dict[str, Any]] = []
        leakage_alerts: list[dict[str, Any]] = []
        if target_column and target_column in df.columns:
            work = df.dropna(subset=[target_column]).copy()
            if len(work) > 20_000:
                work = work.sample(n=20_000, random_state=self.random_seed)
            y = work[target_column]
            feature_cols = [c for c in num_cols if c != target_column]
            if len(work) >= 20 and feature_cols:
                X = work[feature_cols].replace([np.inf, -np.inf], np.nan)
                X = X.fillna(X.median(numeric_only=True)).fillna(0.0)
                is_cls = not (pd.api.types.is_numeric_dtype(y) and y.nunique() > 15)
                try:
                    if is_cls:
                        y_enc = pd.factorize(y)[0]
                        mi = mutual_info_classif(X, y_enc, random_state=self.random_seed)
                    else:
                        y_num = pd.to_numeric(y, errors="coerce").fillna(0.0)
                        mi = mutual_info_regression(X, y_num, random_state=self.random_seed)
                    for col_name, score in sorted(zip(feature_cols, mi), key=lambda x: x[1], reverse=True):
                        s_val = round(float(score), 4)
                        mutual_info_ranking.append({"feature": str(col_name), "mutual_information": s_val})
                        if s_val >= 0.85:
                            leakage_alerts.append(
                                {
                                    "feature": str(col_name),
                                    "signal": f"Very high mutual information ({s_val:.3f}) with target '{target_column}'.",
                                    "severity": "high",
                                    "recommendation": "Verify this feature is known prior to prediction time and not post-event leakage.",
                                }
                            )
                except Exception:
                    pass

            # Also check near-perfect linear correlation with numeric target
            if pd.api.types.is_numeric_dtype(y) and y.nunique() > 2:
                for col_name in feature_cols:
                    corr = work[col_name].corr(pd.to_numeric(y, errors="coerce"))
                    if corr is not None and np.isfinite(corr) and abs(corr) >= 0.96:
                        leakage_alerts.append(
                            {
                                "feature": str(col_name),
                                "signal": f"Near-deterministic correlation (r={corr:.3f}) with target '{target_column}'.",
                                "severity": "critical",
                                "recommendation": "Inspect for direct target leakage or derived-from-target formula.",
                            }
                        )

        # Build interactive relationship network graph
        nodes_set: set[str] = set(num_cols) | set(cat_cols)
        edges: list[dict[str, Any]] = []
        for r in base_rel["numeric_relationships"]:
            if r["method"] == "pearson" and abs(r["coefficient"]) >= 0.2:
                edges.append(
                    {
                        "source": r["column_a"],
                        "target": r["column_b"],
                        "weight": round(abs(r["coefficient"]), 4),
                        "signed_value": round(r["coefficient"], 4),
                        "p_value": r["p_value"],
                        "edge_type": "numeric_pearson",
                    }
                )
        for r in base_rel["categorical_relationships"]:
            if r["cramers_v"] >= 0.15:
                edges.append(
                    {
                        "source": r["column_a"],
                        "target": r["column_b"],
                        "weight": round(r["cramers_v"], 4),
                        "signed_value": round(r["cramers_v"], 4),
                        "p_value": r["p_value"],
                        "edge_type": "categorical_cramers_v",
                    }
                )
        for r in num_cat_links:
            eff = float(r["effect_size"]["value"])
            if eff >= 0.05:
                edges.append(
                    {
                        "source": r["numeric_column"],
                        "target": r["categorical_column"],
                        "weight": round(min(1.0, eff), 4),
                        "signed_value": round(eff, 4),
                        "p_value": r["p_value"],
                        "edge_type": f"num_cat_{r['effect_size']['metric']}",
                    }
                )

        nodes = [
            {"id": col, "group": "numeric" if col in num_cols else "categorical"}
            for col in sorted(nodes_set)
        ]

        return {
            "status": "completed" if (nodes and (edges or base_rel["numeric_relationships"] or base_rel["categorical_relationships"])) else "not_applicable",
            "base_relationships": base_rel,
            "numeric_categorical_relationships": num_cat_links,
            "redundant_feature_groups": redundant_groups,
            "mutual_information_ranking": mutual_info_ranking,
            "target_leakage_alerts": leakage_alerts,
            "network": {"nodes": nodes, "edges": edges[:120]},
        }
