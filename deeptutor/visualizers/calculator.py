"""Declarative, bounded arithmetic for slider-based learning calculators."""

from __future__ import annotations

import math
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

Number = Annotated[float, Field(ge=-1e9, le=1e9, allow_inf_nan=False)]


class CalculatorSlider(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    label: str = Field(min_length=1, max_length=80)
    unit: str = Field(default="", max_length=24)
    min: Number
    max: Number
    step: float = Field(ge=1e-6, le=1e9, allow_inf_nan=False)
    initial: Number
    coefficient: Number

    @model_validator(mode="after")
    def validate_range(self) -> CalculatorSlider:
        if not self.min <= self.initial <= self.max or self.min >= self.max:
            raise ValueError("initial must lie within a nonempty range")
        steps = (self.max - self.min) / self.step
        initial_steps = (self.initial - self.min) / self.step
        if steps < 1 or steps > 100_000:
            raise ValueError("range must contain between 1 and 100000 steps")
        if not math.isclose(steps, round(steps), abs_tol=1e-7, rel_tol=0):
            raise ValueError("max must align with min and step")
        if not math.isclose(initial_steps, round(initial_steps), abs_tol=1e-7, rel_tol=0):
            raise ValueError("initial must align with min and step")
        return self


class CalculatorPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    sliders: list[CalculatorSlider] = Field(min_length=1, max_length=6)
    result_label: str = Field(min_length=1, max_length=80)
    result_prefix: str = Field(default="", max_length=24)
    result_suffix: str = Field(default="", max_length=24)
    base: Number = 0
    precision: int = Field(default=2, ge=0, le=4)


def validate_calculator(raw: str) -> tuple[bool, Any, str]:
    try:
        payload = CalculatorPayload.model_validate_json(raw)
    except ValidationError as exc:
        return False, None, str(exc)
    return True, payload.model_dump(mode="json"), ""
