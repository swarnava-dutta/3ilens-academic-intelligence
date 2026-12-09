"""Shared submission ownership and result visibility rules."""
from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import or_
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

import hashing
from database import StudentSubmission, TestAssignment
if TYPE_CHECKING:
    from schemas import SubmissionOrigin


def origin_of(sub: StudentSubmission) -> SubmissionOrigin:
    return sub.origin or "staff"


def is_private_practice(sub: StudentSubmission) -> bool:
    return origin_of(sub) == "student" and not sub.shared_with_institute


def is_staff_visible(sub: StudentSubmission) -> bool:
    return not is_private_practice(sub)


def staff_visible_clause() -> ColumnElement[bool]:
    return or_(
        StudentSubmission.origin.is_(None),
        StudentSubmission.origin != "student",
        StudentSubmission.shared_with_institute.is_(True),
    )


def owns(sub: StudentSubmission, student_key: str, is_demo: bool) -> bool:
    return hashing.student_key(sub) == student_key and bool(sub.is_demo) == bool(is_demo)


def student_marks_visible(db: Session, sub: StudentSubmission) -> bool:
    origin = origin_of(sub)
    if origin == "student":
        return True
    if sub.assignment_id is not None:
        assignment = db.get(TestAssignment, sub.assignment_id)
        if assignment is not None and assignment.test_id == sub.test_id and assignment.result_visibility == "immediate":
            return True
    return sub.result is not None and sub.result.release_status == "RELEASED"
