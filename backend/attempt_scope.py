"""Incomplete attempts use answered, non-bonus questions."""
from __future__ import annotations

from collections.abc import Mapping
from math import ceil
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from database import EvaluationResult

PARTIAL_ATTEMPT_SHARE = 0.5


def is_partial_attempt(answered: int, scorable: int) -> bool:
    return scorable >= 1 and answered < ceil(PARTIAL_ATTEMPT_SHARE * scorable)


def is_partial_counts(counts: Mapping[str, int]) -> bool:
    return is_partial_attempt(counts["attempted"], counts["total_questions"] - counts["bonus"])


def is_partial_result(result: EvaluationResult) -> bool:
    from analytics import outcome_counts

    return is_partial_counts(outcome_counts(result.question_evaluations))
