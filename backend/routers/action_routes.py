"""Pending actions: a student's recommended actions, done now or kept for a date.

- POST  /api/students/{student_key}/actions (PlanActionInput) -> 201 PlanActionOut (200 when it
        updates the same pending action: same kind, chapter and subject across reports; the title
        counts only when there is no chapter or subject)
        404 unknown_submission / 422 student_mismatch
- GET   /api/students/{student_key}/actions?status=pending|done -> PlanActionOut[]
        pending: by due date (overdue first, undated last); done: newest first
- PATCH /api/actions/{id} (PlanActionPatch: status, due_date, reason) -> PlanActionOut (404 unknown_action)

student_key is hashing.student_key (the roll number, else a slug of the name), as on Students.
"""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import hashing
import internal_auth
import visibility
from database import PlanAction, StudentSubmission, get_db, utcnow
from errors import ApiError
from schemas import StudentActionInput, StudentActionOut, StudentActionPatch, StudentActionStatusLit

router = APIRouter(tags=["Pending actions"])
DbSession = Annotated[Session, Depends(get_db)]
StudentKey = Annotated[str, Path(min_length=1, max_length=hashing.STUDENT_REF_MAX)]
ActionStatus = StudentActionStatusLit
Viewer = Annotated[internal_auth.StudentViewer | None, Depends(internal_auth.optional_student_viewer)]


# The models live in schemas.py (contract: types.ts StudentAction*); the old names stay importable.
PlanActionInput = StudentActionInput
PlanActionPatch = StudentActionPatch
PlanActionOut = StudentActionOut


def pending_identity(student_key: str, kind: str, chapter: str | None,
                     subject: str | None, title: str) -> str:
    """A report-independent, NULL-safe identity for a student's pending action."""
    return hashing.pending_action_key(student_key, kind, chapter, subject, title)


def _same_action(student_key: str, kind: str, chapter: str | None, subject: str | None, title: str) -> list[Any]:
    """SQL conditions for the pending rows with the same identity as pending_identity()."""
    clauses = [PlanAction.student_key == student_key, PlanAction.status == "pending", PlanAction.kind == kind,
               PlanAction.chapter == chapter, PlanAction.subject == subject]  # "== None" compiles to IS NULL
    if not chapter and not subject:
        clauses.append(PlanAction.title == title)
    return clauses


def _can_view(db: Session, row: PlanAction, viewer: internal_auth.StudentViewer | None,
              submissions: dict[int, StudentSubmission] | None = None) -> bool:
    if viewer is not None and row.student_key != viewer.student_key:
        return False
    if row.submission_id is None:
        return True
    sub = db.get(StudentSubmission, row.submission_id) if submissions is None else submissions.get(row.submission_id)
    if sub is None:
        return False
    if viewer is not None:
        # A kept action is the student's own record: it stays listed when its report is withheld
        # again (re-graded or corrected and awaiting release). New actions still need visible marks
        # (create_action).
        return visibility.owns(sub, viewer.student_key, viewer.is_demo)
    return visibility.is_staff_visible(sub)


def _set_status(row: PlanAction, status: ActionStatus) -> None:
    if status != row.status:
        row.status = status
        row.completed_at = utcnow() if status == "done" else None
    if status == "done":
        if row.completion_type != "evidence":
            row.completion_type = "self_reported"
    else:
        row.completion_type = None
        row.evidence_submission_id = None
        row.evidence_attempt_id = None
    row.pending_key = pending_identity(
        row.student_key, row.kind, row.chapter, row.subject, row.title,
    ) if status == "pending" else None


def _newer_report(db: Session, current: int | None, incoming: int | None,
                  submissions: dict[int, StudentSubmission] | None = None) -> int | None:
    if current is None or incoming is None or current == incoming:
        return incoming if incoming is not None else current
    old, new = ((db.get(StudentSubmission, current), db.get(StudentSubmission, incoming)) if submissions is None
                else (submissions.get(current), submissions.get(incoming)))
    if old is None or (new is not None and (new.created_at, new.id) > (old.created_at, old.id)):
        return incoming
    return current


def _commit_action(db: Session, row: PlanAction, *, updates: dict[str, Any],
                   status: ActionStatus, viewer: internal_auth.StudentViewer | None = None) -> tuple[PlanAction, bool]:
    """Reuse the pending row if another request won the unique-identity insert."""
    identity = row.pending_key
    try:
        db.commit()
        return row, False
    except IntegrityError:
        db.rollback()
        existing = db.scalar(select(PlanAction).where(PlanAction.pending_key == identity)) if identity else None
        if existing is None:
            raise
        if not _can_view(db, existing, viewer):
            raise ApiError(404, f"Action {existing.id} not found.", "unknown_action")
        for field, value in updates.items():
            if field == "submission_id":
                value = _newer_report(db, existing.submission_id, value)
            setattr(existing, field, value)
        _set_status(existing, status)
        db.commit()
        return existing, True


@router.post("/api/students/{student_key}/actions", response_model=PlanActionOut, status_code=201)
def create_action(student_key: StudentKey, body: PlanActionInput, db: DbSession, response: Response, viewer: Viewer) -> PlanAction:
    """Keep a recommended action for a date, or record it as done. Sending the same pending action
    again (same kind, chapter and subject across reports) moves its date or completes it."""
    if viewer is not None:
        student_key = viewer.student_key
    if body.submission_id is not None:
        sub = db.get(StudentSubmission, body.submission_id)
        if sub is None or (viewer is None and not visibility.is_staff_visible(sub)) or (viewer is not None and (not visibility.owns(sub, viewer.student_key, viewer.is_demo)
                                                   or not visibility.student_marks_visible(db, sub))):
            raise ApiError(404, f"Submission {body.submission_id} not found.", "unknown_submission")
        if hashing.student_key(sub) != student_key:
            raise ApiError(422, f"Submission {body.submission_id} belongs to another student.", "student_mismatch")
    row = db.scalar(
        select(PlanAction).where(*_same_action(student_key, body.kind, body.chapter, body.subject, body.title))
        .order_by(PlanAction.id.desc()).limit(1)
    )
    if row is None:
        row = PlanAction(
            student_key=student_key, submission_id=body.submission_id, title=body.title, chapter=body.chapter,
            subject=body.subject, kind=body.kind, status="pending",
        )
        db.add(row)
    else:
        if not _can_view(db, row, viewer):
            raise ApiError(404, f"Action {row.id} not found.", "unknown_action")
        response.status_code = 200
    updates: dict[str, Any] = {"due_date": body.due_date.isoformat() if body.due_date else None}
    if body.submission_id is not None:
        updates["submission_id"] = _newer_report(db, row.submission_id, body.submission_id)
        if updates["submission_id"] == body.submission_id:
            updates["title"] = body.title  # the newest report's wording
    for field in ("reason", "priority", "estimate_min"):
        if field in body.model_fields_set:
            updates[field] = getattr(body, field)
    for field, value in updates.items():
        setattr(row, field, value)
    _set_status(row, body.status)
    row, reused = _commit_action(db, row, updates=updates, status=body.status, viewer=viewer)
    if reused:
        response.status_code = 200
    return row


@router.get("/api/students/{student_key}/actions", response_model=list[PlanActionOut])
def list_actions(student_key: StudentKey, db: DbSession, viewer: Viewer, status: ActionStatus = "pending") -> list[PlanActionOut]:
    if viewer is not None:
        student_key = viewer.student_key
    query = select(PlanAction).where(PlanAction.student_key == student_key, PlanAction.status == status)
    if status == "pending":
        query = query.order_by(PlanAction.due_date.is_(None), PlanAction.due_date, PlanAction.created_at, PlanAction.id)
    else:
        query = query.order_by(PlanAction.completed_at.desc(), PlanAction.id.desc())
    candidates = list(db.scalars(query))
    ids = {row.submission_id for row in candidates if row.submission_id is not None}
    submissions = {sub.id: sub for sub in db.scalars(select(StudentSubmission).where(
        StudentSubmission.id.in_(ids)))} if ids else {}
    rows = [row for row in candidates if _can_view(db, row, viewer, submissions)]
    if status != "pending":
        return [PlanActionOut.model_validate(row) for row in rows]
    grouped: dict[str, PlanActionOut] = {}
    for row in rows:
        key = pending_identity(row.student_key, row.kind, row.chapter, row.subject, row.title)
        candidate = PlanActionOut.model_validate(row)
        current = grouped.get(key)
        if current is None:
            grouped[key] = candidate
        else:
            grouped[key] = current.model_copy(update={
                "submission_id": _newer_report(db, current.submission_id, row.submission_id, submissions),
                **{field: getattr(current, field) or getattr(candidate, field)
                   for field in ("reason", "priority", "estimate_min")},
            })
    return list(grouped.values())


@router.patch("/api/actions/{action_id}", response_model=PlanActionOut)
def update_action(action_id: int, body: PlanActionPatch, db: DbSession, viewer: Viewer) -> PlanAction:
    """Complete an action (status done), reopen it (pending) or reschedule it (due_date)."""
    row = db.get(PlanAction, action_id)
    if row is None or not _can_view(db, row, viewer):
        raise ApiError(404, f"Action {action_id} not found.", "unknown_action")
    if body.status == "done":
        duplicates = db.scalars(select(PlanAction).where(
            *_same_action(row.student_key, row.kind, row.chapter, row.subject, row.title), PlanAction.id != row.id))
        for duplicate in duplicates:
            if _can_view(db, duplicate, viewer):
                _set_status(duplicate, "done")
    _set_status(row, body.status or row.status)
    updates: dict[str, Any] = {}
    if "due_date" in body.model_fields_set:
        updates["due_date"] = body.due_date.isoformat() if body.due_date else None
    if "reason" in body.model_fields_set:
        updates["reason"] = body.reason
    for field, value in updates.items():
        setattr(row, field, value)
    row, _reused = _commit_action(
        db, row, updates=updates, status=row.status, viewer=viewer,
    )
    return row
