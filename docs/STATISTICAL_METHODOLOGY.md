# DecisionIQ — Statistical Methodology

## Implemented Methods & Assumptions

1. **Descriptive & Robust Statistics (`statistical.py`, `advanced_stats.py`):**
   - Parametric location & spread: mean, sample variance/std ($ddof=1$), skewness, excess kurtosis, CV (only for non-negative ratio variables with positive mean).
   - Robust alternatives: median, IQR, MAD, 10% trimmed mean, 5% Winsorized standard deviation, percentile bootstrap 95% confidence intervals.
   - Normality: Shapiro-Wilk ($n \le 5{,}000$) and D'Agostino-Pearson ($n > 5{,}000$).
2. **Hypothesis Testing & Group Comparisons (`advanced_stats.py`):**
   - Automatic selection based on Shapiro-Wilk normality and Levene variance-homogeneity checks:
     - 2 groups: Student's t-test (equal variance, Cohen's $d$), Welch's t-test (unequal variance, Cohen's $d$), or Mann-Whitney U (non-parametric, rank-biserial $r$).
     - $\ge 3$ groups: One-way ANOVA ($\eta^2$) or Kruskal-Wallis ($\epsilon^2$).
3. **Relationships & Feature Intelligence (`relationships.py`, `feature_intelligence.py`):**
   - Pearson, Spearman, Kendall correlations with Benjamini-Hochberg FDR multiple-testing correction (`statsmodels.stats.multitest.multipletests`).
   - Chi-square + Cramér's V with explicit expected-count assumption checks ($\min E \ge 1$ and $\le 20\%$ of cells $< 5$).
   - Mutual information & target leakage alerts; VIF multicollinearity diagnostics (`multicollinearity.py`).
4. **Drift Monitoring (`drift.py`):**
   - Population Stability Index (PSI), Kolmogorov-Smirnov 2-sample test, Wasserstein distance (numeric), and Jensen-Shannon divergence (categorical).

## Epistemic Guardrails
- Statistical significance ($p < 0.05$) is never equated with practical or business significance.
- Observational associations are never reported as causal proof.
