"""Intake helpers (see API_CONTRACT.md):

- POST /api/intake/inspect   multipart `file` (+ optional `rubric_id`) -> PaperInspection

Reads the file's text layer locally (no AI call, nothing stored) and says whether it looks like a
student's answer sheet, a printed MCQ paper or a question paper with its answer key, so the intake
page can offer "draft the rubric from it" before anything is uploaded. Same size, type and
decoding checks as POST /api/upload; a PDF over the page limit is still described (200 with
within_page_limit=false).

With rubric_id, a printed paper (paper_detect.printed_paper: its text layer has printed questions
with option lists) is also checked against that rubric (rubric_match: same paper and version?
paper_match) - null otherwise, also for a typed answer sheet. The verdict is the pipeline's
(paper_detect.rubric_check): the printed-question comparison when it holds or finds the rubric's
questions on the paper; else, when it cannot tell, a printed paper with far more numbered questions
than a non-MCQ rubric has questions is reported as a mismatch (paper_match.shape_check, a factual
message - nothing has been uploaded yet). rubric_id errors use the upload's codes: 422
invalid_rubric (not an integer), 422 unknown_rubric.
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

import paper_detect
import cohort
import hashing
import internal_auth
import pipeline
import practice_tests
import result_view
import rubric_store
import uploads
import visibility
from config import get_settings
from database import INPUT_DOCUMENT, INPUT_VOICE, PracticeTest, Rubric, StudentSubmission, SubmissionStatus, TestAssignment, append_log, get_db
from errors import ApiError
from schemas import PaperInspection, SelfReportInput, SubmissionOut

router = APIRouter(tags=["Intake"])
DbSession = Annotated[Session, Depends(get_db)]


def _rubric(db: Session, rubric_id: str | None) -> Rubric | None:
    if rubric_id is None or not rubric_id.strip():
        return None
    try:
        rid = int(rubric_id.strip())
    except ValueError as exc:
        raise ApiError(422, "rubric_id must be an integer.", "invalid_rubric") from exc
    rubric = db.get(Rubric, rid)
    if rubric is None:
        raise ApiError(422, f"Rubric {rid} does not exist.", "unknown_rubric")
    return rubric


@router.post("/api/intake/inspect", response_model=PaperInspection)
def inspect_intake_file(
    db: DbSession,
    file: Annotated[UploadFile | None, File()] = None,
    rubric_id: Annotated[str | None, Form()] = None,
) -> PaperInspection:
    settings = get_settings()
    if file is None or not file.filename:
        raise ApiError(422, "Attach the file to inspect.", "missing_file")
    rubric = _rubric(db, rubric_id)
    limit = settings.max_upload_bytes
    if file.size is not None and file.size > limit:
        raise ApiError(413, f"File is larger than the {settings.max_upload_mb} MB limit.", "too_large")
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise ApiError(413, f"File is larger than the {settings.max_upload_mb} MB limit.", "too_large")
    inspection, texts = paper_detect.inspect_document(data, settings)
    if rubric is not None:
        # None unless a printed paper: a typed answer sheet's text would read as a different paper.
        match = paper_detect.rubric_check(
            inspection, texts, rubric.content, rubric_label=rubric_store.rubric_label(rubric)
        )
        if match is not None:
            inspection = inspection.model_copy(update={"rubric_match": match})
    return inspection


def _save_self_report(sub: StudentSubmission, report: SelfReportInput) -> None:
    sub.self_reported_started_at = report.self_reported_started_at
    sub.self_reported_finished_at = report.self_reported_finished_at
    sub.test_conditions = report.test_conditions
    start = report.self_reported_started_at.isoformat() if report.self_reported_started_at else "not provided"
    finish = report.self_reported_finished_at.isoformat() if report.self_reported_finished_at else "not provided"
    conditions = f" Conditions: {report.test_conditions}." if report.test_conditions else ""
    append_log(sub, "Ingestion", f"Self-reported: started {start}, finished {finish} (not verified).{conditions}")


@router.post("/api/tests/{test_id}/sheets", status_code=202, response_model=SubmissionOut)
def upload_test_sheet(
    test_id: int,
    background_tasks: BackgroundTasks,
    db: DbSession,
    file: Annotated[UploadFile | None, File()] = None,
    student_name: Annotated[str | None, Form()] = None,
    roll_no: Annotated[str | None, Form()] = None,
    origin: Annotated[str | None, Form()] = None,
    assignment_id: Annotated[int | None, Form()] = None,
    batch_id: Annotated[str | None, Form()] = None,
    self_reported_started_at: Annotated[str | None, Form()] = None,
    self_reported_finished_at: Annotated[str | None, Form()] = None,
    test_conditions: Annotated[str | None, Form()] = None,
    language_hints: Annotated[str | None, Form()] = None,
    viewer: Annotated[internal_auth.StudentViewer | None, Depends(internal_auth.optional_student_viewer)] = None,
) -> SubmissionOut:
    # Use the ordinary upload's identity, batch and language validation rules.
    from main import _resolve_batch, _validate_language_hints, _validate_roll_no

    test = db.get(PracticeTest, test_id)
    if test is None:
        raise ApiError(404, f"Test {test_id} does not exist.", "unknown_test")
    if viewer is not None:
        internal_auth.validate_upload_identity(viewer, student_name=student_name, roll_no=roll_no,
                                              batch_id=batch_id, origin=origin)
        student_name, origin, roll_no = viewer.name, "student", None
        batch_id = str(viewer.batch_id) if viewer.batch_id is not None else None
    origin = origin or "staff"
    if origin not in ("staff", "student"):
        raise ApiError(422, "origin must be staff or student.", "invalid_origin")
    name = uploads.validate_student_name(student_name)
    roll = _validate_roll_no(roll_no)
    ref = viewer.student_key if viewer else hashing.student_ref_for(name, roll)
    if origin == "student" and (test.origin != "student" or test.student_key != ref):
        raise ApiError(403, "This is not your own practice test.", "not_your_test")
    if origin == "staff" and (test.status or "approved") != "approved":
        raise ApiError(409, "Approve this test before grading printed copies of it.", "test_not_approved")
    assignment = None
    if assignment_id is not None:
        assignment = db.get(TestAssignment, assignment_id)
        if origin != "staff" or assignment is None or assignment.test_id != test.id:
            raise ApiError(422, "The assignment must belong to this test.", "unknown_assignment")
    try:
        report = SelfReportInput.model_validate({
            "self_reported_started_at": self_reported_started_at,
            "self_reported_finished_at": self_reported_finished_at,
            "test_conditions": test_conditions,
        })
    except ValidationError as exc:
        raise ApiError(422, str(exc), "invalid_request") from exc
    languages = _validate_language_hints(language_hints)
    chosen_batch = _resolve_batch(db, batch_id) if assignment is None or assignment.batch_id is None else None
    latest_batch = db.scalar(
        select(StudentSubmission.batch_id)
        .where(StudentSubmission.student_ref == ref)
        .order_by(StudentSubmission.id.desc()).limit(1)
    )
    resolved_batch = assignment.batch_id if assignment is not None and assignment.batch_id is not None else (
        chosen_batch.id if chosen_batch else latest_batch or cohort._context(db, None)[1].id
    )
    if file is None or not file.filename:
        raise ApiError(422, "Attach the answer sheet for this test.", "missing_file")
    settings = get_settings()
    filename = uploads.display_filename(file.filename)
    path, mime, size, digest = uploads.store_upload(file, filename, settings)
    try:
        description, pages = uploads.inspect_document(path, mime, settings)
        rows = practice_tests.questions(db, test)
        if not rows or len(rows) != len(test.qids):
            raise ApiError(422, "The saved paper's questions are incomplete; its key cannot be used.", "incomplete_test")
        rubric = practice_tests._rubric(db, test, rows)
        sub = StudentSubmission(
            student_name=name, student_ref=ref, file_path=str(path.resolve()), original_filename=filename,
            mime_type=mime, status=SubmissionStatus.PENDING, current_step="Queued", processing_log=[],
            is_demo=False, batch_id=resolved_batch, rubric_id=rubric.id, file_hash=digest, file_size=size,
            page_count=pages, language_hints=languages, attempts=0, detected_languages=[],
            origin=origin, test_id=test.id, assignment_id=assignment.id if assignment else None,
            shared_with_institute=False,
            input_kind=INPUT_VOICE if uploads.is_audio_mime(mime) else INPUT_DOCUMENT,
            audio_seconds=uploads.audio_seconds(path, mime) if uploads.is_audio_mime(mime) else None,
        )
        append_log(sub, "Ingestion", (
            f"Received {filename} ({description}, {uploads.human_size(size)}). "
            f"Original kept; SHA-256 {digest[:12]}... recorded for chain of custody."
        ))
        append_log(sub, "Ingestion", (
            f"Answer sheet for saved test {test.id} (paper code {test.id}), graded against the saved test's key."
        ))
        if origin == "student":
            append_log(sub, "Ingestion", "Uploaded by the student as own practice: private until the student shares it.")
        if any(value is not None for value in report.model_dump().values()):
            _save_self_report(sub, report)
        uploads.duplicate_notice(db, sub)
        paper_detect.paper_notice(sub, path, mime, settings, rubric=rubric)
        pipeline.log_queued(sub, rubric)
        db.add(sub)
        db.flush()
        response = result_view.submission_out(sub)
        background_tasks.add_task(pipeline.process_submission, sub.id)
        db.commit()
        return response
    except BaseException:
        db.rollback()
        uploads.discard(path)
        raise


@router.put("/api/me/submissions/{submission_id}/self-report", response_model=SubmissionOut)
def save_self_report(
    submission_id: int,
    report: SelfReportInput,
    db: DbSession,
    viewer: Annotated[internal_auth.StudentViewer, Depends(internal_auth.student_viewer)],
) -> SubmissionOut:
    sub = db.get(StudentSubmission, submission_id)
    if sub is None or not visibility.owns(sub, viewer.student_key, viewer.is_demo):
        raise ApiError(404, "Report not found.", "not_found")
    if visibility.origin_of(sub) != "student":
        raise ApiError(409, "Self-reported time is only available for your own practice.", "not_own_practice")
    _save_self_report(sub, report)
    db.commit()
    return result_view.submission_out(sub)
