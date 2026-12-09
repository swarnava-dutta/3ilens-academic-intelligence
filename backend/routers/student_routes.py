"""Authenticated student reports, visible history and own-practice sharing."""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

import internal_auth
import report_meta
import result_view
import visibility
from database import StudentSubmission, TestAssignment, append_log, get_db
from errors import ApiError
from routers import outputs
from schemas import HistoryEntry, ResultOut, ResultPendingOut, ShareInput, SubmissionOut

router = APIRouter(prefix="/api/me")
DbSession = Annotated[Session, Depends(get_db)]
Viewer = Annotated[internal_auth.StudentViewer, Depends(internal_auth.student_viewer)]


def _load(db: Session, submission_id: int, viewer: internal_auth.StudentViewer) -> StudentSubmission:
    sub = result_view.get_submission(db, submission_id)
    if not visibility.owns(sub, viewer.student_key, viewer.is_demo):
        raise ApiError(404, f"Submission {submission_id} not found.", "not_found")
    return sub


def _submission(db: Session, sub: StudentSubmission) -> SubmissionOut:
    out = result_view.submission_out(sub)
    if result_view.is_completed(sub) and not visibility.student_marks_visible(db, sub):
        return out.model_copy(update={"withheld": True, "total_score": None, "percentage": None, "urgency": None})
    return out


def _history(db: Session, viewer: internal_auth.StudentViewer) -> list[HistoryEntry]:
    entries = report_meta.history_for(
        db, student_ref=viewer.student_key, is_demo=viewer.is_demo, include_private=True,
    )
    if not entries:
        return []
    submissions = {sub.id: sub for sub in db.scalars(
        select(StudentSubmission).options(joinedload(StudentSubmission.result))
        .where(StudentSubmission.id.in_([entry["submission_id"] for entry in entries]))
    )}
    # Keep the assignments alive in the identity map for the shared visibility checks.
    _assignments = list(db.scalars(select(TestAssignment).where(TestAssignment.id.in_(
        {sub.assignment_id for sub in submissions.values() if sub.assignment_id is not None}
    )))) if any(sub.assignment_id is not None for sub in submissions.values()) else []
    visible = []
    for entry in entries:
        sub = submissions.get(entry["submission_id"])
        if sub is not None and visibility.owns(sub, viewer.student_key, viewer.is_demo) and visibility.student_marks_visible(db, sub):
            visible.append({**entry, "current": False})
    if visible:
        visible[-1]["current"] = True
    return [HistoryEntry.model_validate(entry) for entry in visible]


def _visible(db: Session, sub: StudentSubmission) -> None:
    if not result_view.is_completed(sub) or not visibility.student_marks_visible(db, sub):
        raise ApiError(404, f"Submission {sub.id} not found.", "not_found")


@router.get("/submissions", response_model=list[SubmissionOut])
def submissions(db: DbSession, viewer: Viewer) -> list[SubmissionOut]:
    query = (select(StudentSubmission).options(
        selectinload(StudentSubmission.result), selectinload(StudentSubmission.rubric),
    ).where(
        StudentSubmission.is_demo.is_(viewer.is_demo),
        or_(StudentSubmission.student_ref == viewer.student_key, StudentSubmission.student_ref.is_(None)),
    ).order_by(StudentSubmission.created_at.desc(), StudentSubmission.id.desc()))
    return [_submission(db, sub) for sub in db.scalars(query).all()
            if visibility.owns(sub, viewer.student_key, viewer.is_demo)]


@router.get("/history", response_model=list[HistoryEntry])
def history(db: DbSession, viewer: Viewer) -> list[HistoryEntry]:
    return _history(db, viewer)


@router.get("/results/{submission_id}", response_model=ResultOut,
            responses={202: {"model": ResultPendingOut}})
def result(submission_id: int, db: DbSession, viewer: Viewer) -> Any:
    sub = _load(db, submission_id, viewer)
    if not result_view.is_completed(sub):
        pending = result_view.pending_out(sub)
        if visibility.origin_of(sub) != "student" and not visibility.student_marks_visible(db, sub):
            pending = pending.model_copy(update={"processing_log": [],
                "submission": pending.submission.model_copy(update={"total_score": None, "percentage": None, "urgency": None})})
        return JSONResponse(status_code=202, content=pending.model_dump(mode="json"))
    if not visibility.student_marks_visible(db, sub):
        pending = ResultPendingOut(
            status="COMPLETED", withheld="awaiting_release",
            detail="Marked. Your teacher reviews the marks before you see them.",
            submission=_submission(db, sub), processing_log=[],
        )
        return JSONResponse(status_code=202, content=pending.model_dump(mode="json"))
    return result_view.student_result(result_view.build_result(db, sub, history=_history(db, viewer)))


@router.get("/results/{submission_id}/versions/{version}", response_model=ResultOut)
def result_version(submission_id: int, version: int, db: DbSession, viewer: Viewer) -> ResultOut:
    sub = _load(db, submission_id, viewer)
    _visible(db, sub)
    return result_view.student_result(outputs.result_version_for(db, sub, version)).model_copy(update={"history": _history(db, viewer)})


@router.get("/results/{submission_id}/pdf", response_class=Response)
def result_pdf(
    submission_id: int, db: DbSession, viewer: Viewer,
    version: Annotated[int | None, Query(ge=1)] = None,
) -> Response:
    sub = _load(db, submission_id, viewer)
    _visible(db, sub)
    return outputs.report_pdf_for(db, sub, version=version, history=_history(db, viewer))


@router.post("/submissions/{submission_id}/share", response_model=SubmissionOut)
def share(submission_id: int, body: ShareInput, db: DbSession, viewer: Viewer) -> SubmissionOut:
    sub = _load(db, submission_id, viewer)
    if visibility.origin_of(sub) != "student":
        raise ApiError(409, "Only your own practice can be shared or made private.", "not_own_practice")
    sub.shared_with_institute = body.shared
    append_log(sub, "Sharing", "Shared with the institute by the student." if body.shared
               else "Made private again by the student.")
    db.commit()
    return _submission(db, sub)
