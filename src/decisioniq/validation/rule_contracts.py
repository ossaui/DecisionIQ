
from typing import Any, Literal

import re
import yaml

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator
)

from decisioniq.utils.config import PROJECT_ROOT


Operator = Literal[
    "eq", "ne",
    "gt", "ge",
    "lt", "le",
    "in", "not_in",
    "startswith", "endswith",
    "is_null", "not_null"
]


class Condition(BaseModel):

    model_config = ConfigDict(
        extra="forbid"
    )

    column: str = Field(min_length=1)

    operator: Operator

    value: Any = None

    other_column: str | None = None

    @model_validator(mode="after")
    def validate_operand(self):

        unary = self.operator in {
            "is_null", "not_null"
        }

        if unary:

            if (
                self.value is not None
                or self.other_column is not None
            ):
                raise ValueError(
                    "Null operators do not require operands."
                )

            return self

        if (
            self.value is None
            and self.other_column is None
        ):
            raise ValueError(
                "A comparison operand is required."
            )

        if (
            self.value is not None
            and self.other_column is not None
        ):
            raise ValueError(
                "Use value or other_column, not both."
            )

        if self.operator in {"in", "not_in"}:

            if (
                not isinstance(self.value, list)
                or not self.value
            ):
                raise ValueError(
                    "Membership operators require a non-empty list."
                )

        if self.operator in {
            "startswith", "endswith"
        }:

            if not isinstance(self.value, str):
                raise ValueError(
                    "String operators require a string value."
                )

        if self.operator in {
            "gt", "ge", "lt", "le"
        } and self.other_column is None:

            if (
                not isinstance(self.value, (int, float))
                or isinstance(self.value, bool)
            ):
                raise ValueError(
                    "Ordered comparisons require numeric operands."
                )

        return self


class BusinessRule(BaseModel):

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True
    )

    id: str = Field(min_length=1)

    name: str = Field(min_length=1)

    description: str = ""

    severity: Literal[
        "critical", "high",
        "medium", "low"
    ] = "medium"

    when: list[Condition] = Field(
        default_factory=list
    )

    condition_mode: Literal[
        "all", "any"
    ] = "all"

    assertion: Condition = Field(
        alias="assert"
    )

    business_impact: str = ""

    enabled: bool = True


class BusinessRuleSet(BaseModel):

    model_config = ConfigDict(
        extra="forbid"
    )

    version: str = "1.0.0"

    industry: str

    rules: list[BusinessRule]

    @model_validator(mode="after")
    def validate_rule_ids(self):

        ids = [
            rule.id
            for rule in self.rules
        ]

        if len(ids) != len(set(ids)):

            raise ValueError(
                "Business rule IDs must be unique."
            )

        return self


def load_business_rules(
    industry: str
) -> BusinessRuleSet:

    if not re.fullmatch(
        r"[a-zA-Z0-9_-]+",
        industry
    ):

        raise ValueError(
            "Invalid industry identifier."
        )

    path = (
        PROJECT_ROOT
        / "configs"
        / "business_rules"
        / f"{industry}.yaml"
    )

    with path.open(
        "r",
        encoding="utf-8-sig"
    ) as file:

        data = yaml.safe_load(file)

    result = BusinessRuleSet.model_validate(
        data
    )

    if result.industry != industry:

        raise ValueError(
            "Rule set industry mismatch."
        )

    return result
