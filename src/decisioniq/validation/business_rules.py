
import operator

import numpy as np
import pandas as pd

from .rule_contracts import (
    BusinessRuleSet,
    Condition
)


class BusinessRuleEngine:

    COMPARISONS = {
        "eq": operator.eq,
        "ne": operator.ne,
        "gt": operator.gt,
        "ge": operator.ge,
        "lt": operator.lt,
        "le": operator.le
    }

    def __init__(
        self,
        rule_set: BusinessRuleSet
    ):

        if not isinstance(
            rule_set,
            BusinessRuleSet
        ):
            raise TypeError(
                "A valid BusinessRuleSet is required."
            )

        self.rule_set = rule_set

    @staticmethod
    def numeric(series):

        converted = pd.to_numeric(
            series,
            errors="coerce"
        )

        converted = converted.replace(
            [np.inf, -np.inf],
            np.nan
        )

        boolean_values = series.map(
            lambda value: isinstance(
                value, (bool, np.bool_)
            )
        )

        return converted.mask(boolean_values)

    @classmethod
    def evaluate_condition(
        cls,
        df,
        condition: Condition
    ):

        left = df[condition.column]

        op = condition.operator

        right = (
            df[condition.other_column]
            if condition.other_column is not None
            else condition.value
        )

        known = left.notna()

        if isinstance(right, pd.Series):

            known &= right.notna()

        if op == "is_null":

            return left.isna().astype("boolean")

        if op == "not_null":

            return left.notna().astype("boolean")

        if op in {
            "gt", "ge", "lt", "le"
        }:

            left = cls.numeric(left)

            known &= left.notna()

            if isinstance(right, pd.Series):

                right = cls.numeric(right)

                known &= right.notna()

            result = cls.COMPARISONS[op](
                left, right
            )

        elif op in {"eq", "ne"}:

            if (
                isinstance(right, (int, float))
                and not isinstance(right, bool)
            ):

                left = cls.numeric(left)

                known &= left.notna()

            result = cls.COMPARISONS[op](
                left, right
            )

        elif op == "in":

            result = left.isin(right)

        elif op == "not_in":

            result = ~left.isin(right)

        elif op == "startswith":

            result = (
                left.astype("string")
                .str.startswith(
                    right,
                    na=False
                )
            )

        elif op == "endswith":

            result = (
                left.astype("string")
                .str.endswith(
                    right,
                    na=False
                )
            )

        else:

            raise ValueError(
                f"Unsupported operator: {op}"
            )

        # Three-valued logic:
        # True, False or unknown (pd.NA).
        result = pd.Series(
            result,
            index=df.index,
            dtype="boolean"
        )

        result.loc[~known] = pd.NA

        return result

    @staticmethod
    def required_columns(rule):

        conditions = [
            *rule.when,
            rule.assertion
        ]

        columns = set()

        for condition in conditions:

            columns.add(condition.column)

            if condition.other_column:

                columns.add(
                    condition.other_column
                )

        return columns

    def validate(
        self,
        df,
        include_row_positions=False
    ):

        if not isinstance(df, pd.DataFrame):

            raise TypeError(
                "Input must be a pandas DataFrame."
            )

        working = df.reset_index(drop=True)

        total_rows = len(working)

        results = []

        issues = []

        affected_union = np.zeros(
            total_rows,
            dtype=bool
        )

        duplicate_columns = set(
            working.columns[
                working.columns.duplicated()
            ]
        )

        for rule in self.rule_set.rules:

            base = {
                "rule_id": rule.id,
                "name": rule.name,
                "severity": rule.severity,
                "description": rule.description,
                "business_impact":
                    rule.business_impact
            }

            if not rule.enabled:

                results.append({
                    **base,
                    "status": "disabled"
                })

                continue

            required = self.required_columns(
                rule
            )

            missing = required - set(
                working.columns
            )

            ambiguous = (
                required & duplicate_columns
            )

            if missing or ambiguous:

                results.append({
                    **base,
                    "status": "not_evaluable",
                    "missing_columns":
                        sorted(missing),
                    "ambiguous_columns":
                        sorted(ambiguous)
                })

                continue

            if rule.when:

                condition_results = [
                    self.evaluate_condition(
                        working,
                        condition
                    )
                    for condition in rule.when
                ]

                applicable = (
                    condition_results[0].copy()
                )

                for condition in condition_results[1:]:

                    if rule.condition_mode == "all":

                        applicable &= condition

                    else:

                        applicable |= condition

            else:

                applicable = pd.Series(
                    True,
                    index=working.index,
                    dtype="boolean"
                )

            assertion = self.evaluate_condition(
                working,
                rule.assertion
            )

            eligible = (
                applicable.fillna(False)
                & assertion.notna()
            )

            violations = (
                eligible
                & ~assertion.fillna(False)
            )

            mask = violations.to_numpy(
                dtype=bool
            )

            affected_union |= mask

            applicable_count = int(
                applicable.fillna(False).sum()
            )

            evaluated = int(
                eligible.sum()
            )

            affected = int(mask.sum())

            unknown = int(
                applicable.isna().sum()
            )

            unknown += int(
                (
                    applicable.fillna(False)
                    & assertion.isna()
                ).sum()
            )

            status = (
                "failed"
                if affected
                else "not_evaluable"
                if evaluated == 0 and unknown
                else "not_applicable"
                if evaluated == 0
                else "partial"
                if unknown
                else "passed"
            )

            result = {
                **base,

                "status": status,

                "required_columns":
                    sorted(required),

                "applicable_rows":
                    applicable_count,

                "evaluated_rows": evaluated,

                "unknown_rows": unknown,

                "not_applicable_rows":
                    int(
                        (
                            applicable == False
                        ).fillna(False).sum()
                    ),

                "affected_rows": affected,

                "affected_percentage": (
                    round(
                        affected / evaluated * 100,
                        4
                    )
                    if evaluated
                    else None
                )
            }

            results.append(result)

            if affected:

                issue = {
                    **result,
                    "scope": "row"
                }

                if include_row_positions:

                    issue["row_positions"] = (
                        np.flatnonzero(mask).tolist()
                    )

                issues.append(issue)

        statuses = [
            "passed",
            "failed",
            "partial",
            "not_applicable",
            "not_evaluable",
            "disabled"
        ]

        counts = {
            status: sum(
                item["status"] == status
                for item in results
            )
            for status in statuses
        }

        affected = int(
            affected_union.sum()
        )

        active = (
            len(results) - counts["disabled"]
        )

        overall_status = (
            "failed"
            if counts["failed"]
            else "not_applicable"
            if active == 0
            else "not_evaluable"
            if counts["not_evaluable"] == active
            else "partial"
            if counts["partial"]
            or counts["not_evaluable"]
            else "not_applicable"
            if counts["not_applicable"] == active
            else "passed"
        )

        report = {

            "industry":
                self.rule_set.industry,

            "rule_set_version":
                self.rule_set.version,

            "status": overall_status,

            "summary": {

                "total_rows": total_rows,

                "configured_rules":
                    len(results),

                "active_rules": active,

                "rule_status_counts": counts,

                "affected_rows": affected,

                "unflagged_rows":
                    total_rows - affected,

                "affected_percentage": (
                    round(
                        affected / total_rows * 100,
                        4
                    )
                    if total_rows
                    else None
                )
            },

            "severity_summary": {
                severity: sum(
                    issue["severity"] == severity
                    for issue in issues
                )
                for severity in [
                    "critical", "high",
                    "medium", "low"
                ]
            },

            "rules": results,

            "issues": issues,

            "interpretation": (
                "Business rule violations require "
                "domain-specific interpretation. "
                "Unknown conditions are not treated "
                "as successful checks. "
                "No records were modified or removed."
            )
        }

        if include_row_positions:

            report["affected_row_positions"] = (
                np.flatnonzero(
                    affected_union
                ).tolist()
            )

        return report
