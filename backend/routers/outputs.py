"""Output endpoints (API_CONTRACT.md, "Outputs"): branded PDFs, the ZIP bundle, the faculty
release gate, SIMULATED WhatsApp delivery with signed download links, student cards, longitudinal
history and the dashboard filter options.

WhatsApp is never really sent: a delivery is recorded as BLOCKED_TEMPLATE_PENDING (default,
WHATSAPP_MODE=blocked) or SIMULATED_NOT_SENT (WHATSAPP_MODE=simulate), with a masked recipient and
a signed, expiring /api/download/{token} link.

Student PDFs are cached as artifacts/<submission id>/report_r<result id>_<release status>.pdf with a
sidecar .key file (hash of the rendered content); a changed release state, a new result or any
change to the report content produces a fresh render.
"""
from __future__ import annotations

import io
import logging
import os
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

import analytics
import attempt_scope
import cohort as cohort_module
import provenance
import report_meta
import reports
import result_view
import results_store
import roster
import sittings
import visibility
from config import get_settings
from database import (
    Batch,
    Delivery,
    EvaluationResult,
    OcrReview,
    Rubric,
    StudentSubmission,
    SubmissionStatus,
    append_log,
    get_db,
    utcnow,
)
from errors import ApiError
from hashing import sha256_bytes, sha256_json
from schemas import (
    URGENCIES,
    BatchOut,
    DashboardFilters,
    DeliveryInput,
    DeliveryOut,
    HistoryEntry,
    ReleaseInfo,
    ReleaseCheck,
    ReleaseGate,
    ReleaseInput,
    ResultOut,
    ResultVersionOut,
    StudentCard,
    StudentRoster,
    TestOption,
    UrgencyLit,
)

logger = logging.getLogger("3ilens.outputs")

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]

RENDER_VERSION = "sair-pdf-v7"   # invalidate cached reports after source and accuracy wording changes
PDF_MEDIA_TYPE = "application/pdf"


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _load(db: Session, submission_id: int) -> StudentSubmission:
    sub = db.get(
        StudentSubmission,
        submission_id,
        options=[selectinload(StudentSubmission.result), selectinload(StudentSubmission.rubric)],
    )
    if sub is None or not visibility.is_staff_visible(sub):
        raise ApiError(404, f"Submission {submission_id} not found.", "unknown_submission")
    return sub


def _require_completed(sub: StudentSubmission) -> EvaluationResult:
    if not result_view.is_completed(sub):
        raise ApiError(
            409,
            f"Submission {sub.id} is {sub.status} - reports, release and delivery need a COMPLETED result.",
            "invalid_state",
        )
    assert sub.result is not None
    return sub.result


def _attachment(content: bytes, filename: str, media_type: str = PDF_MEDIA_TYPE) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )


def _render_key(result_out: ResultOut, extra: str = "") -> str:
    """Hash of what the PDF shows. Deliveries, the audit log, updated_at and the per-step latency
    breakdown are not rendered (and change whenever a sign-off or delivery is logged)."""
    dump = result_out.model_dump(
        mode="json",
        exclude={
            "deliveries": True,
            "processing_log": True,
            "submission": {"updated_at": True},
            "latency": {"stages": True},
        },
    )
    return sha256_json({"v": RENDER_VERSION, "result": dump, "extra": extra, "branding": _branding_key()})


def _branding_key() -> str:
    """REPORT_LOGO_PATH and the logo file's mtime, so swapping the logo re-renders cached PDFs."""
    logo = get_settings().report_logo_path
    if logo is None:
        return "text-mark"
    try:
        return f"{logo}:{logo.stat().st_mtime_ns}" if logo.is_file() else f"{logo}:missing"
    except OSError:
        return f"{logo}:unreadable"


def _cached_render(path: Path, key: str, render: Callable[[], bytes]) -> bytes:
    key_path = path.with_suffix(".key")
    try:
        if path.is_file() and key_path.is_file() and key_path.read_text(encoding="utf-8").strip() == key:
            return path.read_bytes()
    except OSError:
        pass
    pdf = render()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
        tmp.write_bytes(pdf)
        os.replace(tmp, path)
        key_path.write_text(key, encoding="utf-8")
    except OSError:
        logger.warning("Could not cache report PDF %s", path.name)
    return pdf


def student_pdf(db: Session, sub: StudentSubmission, *, history: list[HistoryEntry] | None = None) -> tuple[bytes, str]:
    """(PDF bytes, attachment filename) for the CURRENT result of a completed submission."""
    result = _require_completed(sub)
    out = result_view.build_result(db, sub)
    if history is not None:
        out = result_view.student_result(out).model_copy(update={"history": history})
    status = result.release_status or "PROVISIONAL"
    path = results_store.job_dir(sub.id) / f"report_r{result.id}_{status}.pdf"
    pdf = _cached_render(path, _render_key(out), lambda: reports.render_student_pdf(out))
    return pdf, reports.student_pdf_filename(sub.student_name, sub.rubric.name, sub.rubric.version)


def archived_pdf(
    db: Session, sub: StudentSubmission, version: int, *, history: list[HistoryEntry] | None = None
) -> tuple[bytes, str]:
    archived = result_view.find_version(db, sub, version)
    if archived is None:
        raise ApiError(404, f"Submission {sub.id} has no evaluation version {version}.", "unknown_version")
    result, rubric = result_view.archived_result(db, archived, sub)
    out = result_view.build_result_for(db, sub, result, rubric=rubric)
    if history is not None:
        out = result_view.student_result(out).model_copy(update={"history": history})
    label = result_view.superseded_label(db, archived)
    path = results_store.job_dir(sub.id) / f"report_v{archived.id}_SUPERSEDED.pdf"
    pdf = _cached_render(path, _render_key(out, label), lambda: reports.render_student_pdf(out, superseded_by=label))
    name = reports.student_pdf_filename(sub.student_name, rubric.name, f"{rubric.version}-superseded-v{version}")
    return pdf, name


def _submissions(
    db: Session,
    *,
    batch_id: int | None,
    rubric_id: int | None,
    urgency: str | None,
    topic: str | None,
    test_id: int | None = None,
    per_student: bool = False,
    branch_id: int | None = None,
) -> list[StudentSubmission]:
    """Newest first. urgency / topic keep only completed rows that match (like the cohort).
    test_id: every key version of that test; per_student: each student's latest completed sheet."""
    query = (
        select(StudentSubmission)
        .where(visibility.staff_visible_clause())
        .options(
            selectinload(StudentSubmission.result),
            selectinload(StudentSubmission.rubric),
            selectinload(StudentSubmission.batch),
        )
        .order_by(StudentSubmission.created_at.desc(), StudentSubmission.id.desc())
    )
    if batch_id is not None:
        query = query.where(StudentSubmission.batch_id == batch_id)
    if branch_id is not None:
        query = query.join(Batch, StudentSubmission.batch_id == Batch.id).where(Batch.branch_id == branch_id)
    if rubric_id is not None:
        query = query.where(StudentSubmission.rubric_id == rubric_id)
    subs = list(db.scalars(query).all())
    if test_id is not None:
        versions = set(sittings.Families(db).versions(test_id))
        subs = [s for s in subs if s.rubric_id in versions]
    if per_student:
        keep = {s.id for s in sittings.latest_per_student(subs)}
        subs = [s for s in subs if not result_view.is_completed(s) or s.id in keep]
    topic = (topic or "").strip() or None
    if urgency or topic:
        kept = []
        for sub in subs:
            if not result_view.is_completed(sub):
                continue
            assert sub.result is not None
            if urgency and analytics.result_urgency(sub.result)[0] != urgency:
                continue
            if topic and not cohort_module.matches_topic(sub.result, topic):
                continue
            kept.append(sub)
        subs = kept
    return subs


def _cards(subs: list[StudentSubmission]) -> list[StudentCard]:
    batches: dict[int, BatchOut] = {}
    return [result_view.student_card(sub, batches=batches) for sub in subs]


def _cohort_pdf(
    db: Session,
    *,
    batch_id: int | None,
    rubric_id: int | None,
    urgency: str | None,
    topic: str | None,
    test_id: int | None = None,
    per_student: bool = False,
    branch_id: int | None = None,
) -> tuple[bytes, str]:
    cohort = cohort_module.build_cohort(
        db, batch_id=batch_id, rubric_id=rubric_id, urgency=urgency, topic=topic, test_id=test_id,
        per_student=per_student, branch_id=branch_id,
    )
    cards = _cards(_submissions(
        db, batch_id=batch_id, rubric_id=rubric_id, urgency=urgency, topic=topic, test_id=test_id,
        per_student=per_student, branch_id=branch_id,
    ))
    pdf = reports.render_cohort_pdf(cohort, students=cards)
    scope = reports.slug(cohort.batch.name if batch_id is not None else f"branch-{branch_id}" if branch_id is not None else "all-batches")
    stamp = f"{report_meta.to_ist(utcnow()):%Y%m%d}"
    return pdf, f"3iLens_cohort_{scope}_{stamp}.pdf"


# --------------------------------------------------------------------------- #
# PDFs and the bundle
# --------------------------------------------------------------------------- #
@router.get(
    "/api/reports/bundle.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}, "description": "Student PDFs + cohort.pdf"}},
)
def reports_bundle(
    db: DbSession,
    batch_id: int | None = None,
    rubric_id: int | None = None,
    urgency: UrgencyLit | None = None,
    topic: str | None = None,
    test_id: int | None = None,
    per_student: bool = False,
    branch_id: int | None = None,
) -> Response:
    """Every completed student PDF in scope plus cohort.pdf, as one ZIP (per_student: each
    student's latest sheet only, as on the cohort page)."""
    scope = {"batch_id": batch_id, "rubric_id": rubric_id, "urgency": urgency, "topic": topic,
             "test_id": test_id, "per_student": per_student, "branch_id": branch_id}
    subs = [s for s in _submissions(db, **scope) if result_view.is_completed(s)]
    cohort_pdf, _ = _cohort_pdf(db, **scope)
    buffer = io.BytesIO()
    used: set[str] = set()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for sub in sorted(subs, key=lambda s: (s.student_name.casefold(), s.id)):
            pdf, name = student_pdf(db, sub)
            if name in used:
                name = name.removesuffix(".pdf") + f"_sub{sub.id}.pdf"
            used.add(name)
            archive.writestr(name, pdf)
        archive.writestr("cohort.pdf", cohort_pdf)
    stamp = f"{report_meta.to_ist(utcnow()):%Y%m%d_%H%M}"
    return _attachment(buffer.getvalue(), f"3iLens_reports_{stamp}.zip", "application/zip")


@router.get(
    "/api/reports/{submission_id}/pdf",
    response_class=Response,
    responses={200: {"content": {PDF_MEDIA_TYPE: {}}, "description": "Student Academic Intelligence Report"}},
)
def report_pdf(
    submission_id: int,
    db: DbSession,
    version: Annotated[int | None, Query(ge=1)] = None,
) -> Response:
    sub = _load(db, submission_id)
    return report_pdf_for(db, sub, version=version)


def report_pdf_for(
    db: Session, sub: StudentSubmission, *, version: int | None = None, history: list[HistoryEntry] | None = None
) -> Response:
    result = _require_completed(sub)
    if version is not None and version != (result.version or 1):
        pdf, name = archived_pdf(db, sub, version, history=history)
    else:
        pdf, name = student_pdf(db, sub, history=history)
    return _attachment(pdf, name)


@router.get("/api/results/{submission_id}/versions", response_model=list[ResultVersionOut])
def result_versions(submission_id: int, db: DbSession) -> list[dict]:
    """Archived versions + the current result, oldest first."""
    sub = _load(db, submission_id)
    return provenance.version_rows(db, sub, sub.result, sub.rubric, always=True)


@router.get("/api/results/{submission_id}/versions/{version}", response_model=ResultOut)
def result_version(submission_id: int, version: int, db: DbSession) -> ResultOut:
    """One version as a full Result; an archived one has superseded=true (404 unknown_version)."""
    sub = _load(db, submission_id)
    return result_version_for(db, sub, version)


def result_version_for(db: Session, sub: StudentSubmission, version: int) -> ResultOut:
    if sub.result is not None and version == (sub.result.version or 1) and result_view.is_completed(sub):
        return result_view.build_result(db, sub)
    archived = result_view.find_version(db, sub, version)
    if archived is None:
        raise ApiError(404, f"Submission {sub.id} has no evaluation version {version}.", "unknown_version")
    result, rubric = result_view.archived_result(db, archived, sub)
    newer = [row["version"] for row in provenance.version_rows(db, sub, sub.result, sub.rubric) if row["version"] > version]
    out = result_view.build_result_for(db, sub, result, rubric=rubric)
    return out.model_copy(update={"superseded": True, "superseded_by": min(newer, default=None)})


@router.get(
    "/api/cohort/pdf",
    response_class=Response,
    responses={200: {"content": {PDF_MEDIA_TYPE: {}}, "description": "Cohort report"}},
)
def cohort_pdf(
    db: DbSession,
    batch_id: int | None = None,
    rubric_id: int | None = None,
    urgency: UrgencyLit | None = None,
    topic: str | None = None,
    test_id: int | None = None,
    per_student: bool = False,
    branch_id: int | None = None,
) -> Response:
    pdf, name = _cohort_pdf(
        db, batch_id=batch_id, rubric_id=rubric_id, urgency=urgency, topic=topic, test_id=test_id,
        per_student=per_student, branch_id=branch_id,
    )
    return _attachment(pdf, name)


# --------------------------------------------------------------------------- #
# Release gate (faculty sign-off)
# --------------------------------------------------------------------------- #
def _reviewer(body: ReleaseInput) -> tuple[str, str | None]:
    name = " ".join(body.reviewer_name.split())
    if not name:
        raise ApiError(422, "Reviewer name is required.", "invalid_reviewer")
    note = " ".join((body.note or "").split()) or None
    return name, note


def release_gate_for(db: Session, sub: StudentSubmission) -> ReleaseGate:
    result = _require_completed(sub)
    out = result_view.build_result(db, sub)
    key_required = out.rubric.status == "AUTHOR_DRAFT" and out.rubric.source != "saved_test"
    hard_count = max(out.extraction.below_threshold, int(sub.low_confidence_answers or 0))
    reviews = list(db.scalars(select(OcrReview).where(
        OcrReview.submission_id == sub.id, OcrReview.created_at > result.created_at,
    )))
    confirmed = {n for review in reviews for n in (review.after or {}).get("confirmed_questions", [])}
    flagged = {q.question for q in out.question_evaluations if q.student_answer.strip()
               and (q.confidence < out.extraction.threshold or q.selected_option == "UNKNOWN")}
    unresolved = flagged - confirmed
    hard_required = bool(unresolved) or (hard_count > len(flagged) and hard_count > len(confirmed))
    numbers = [
        f"Q{q.question}" for q in out.question_evaluations
        if q.question in unresolved
    ]
    hard_detail = (
        f"{hard_count} {'answer was' if hard_count == 1 else 'answers were'} hard to read"
        + (f" ({', '.join(numbers)})" if numbers else "") + "."
        if hard_count else "No answers were flagged as hard to read."
    )
    if reviews and hard_count:
        hard_detail += " The reading was reviewed after these marks were produced."
    partial = attempt_scope.is_partial_result(result)
    counts = analytics.outcome_counts(result.question_evaluations)
    scorable = counts["total_questions"] - counts["bonus"]
    checks = [
        ReleaseCheck(id="key_checked", label="I checked the answer key", required=key_required,
                     satisfied=not key_required,
                     detail="The answer key was drafted from the paper and is not approved."
                     if key_required else "The answer key is approved or comes from a saved test."),
        ReleaseCheck(id="hard_to_read_checked", label="I checked the hard-to-read answers", required=hard_required,
                     satisfied=not hard_required, detail=hard_detail),
        ReleaseCheck(id="incomplete_attempt_ok", label="Release this incomplete attempt", required=partial,
                     satisfied=not partial,
                     detail=f"Only {counts['attempted']} of {scorable} questions were answered."
                     if partial else "At least half of the questions were answered."),
    ]
    return ReleaseGate(submission_id=sub.id, can_release=all(c.satisfied for c in checks), checks=checks)


@router.get("/api/results/{submission_id}/release-gate", response_model=ReleaseGate)
def get_release_gate(submission_id: int, db: DbSession) -> ReleaseGate:
    return release_gate_for(db, _load(db, submission_id))


@router.post("/api/results/{submission_id}/release", response_model=ReleaseInfo)
def release_result(submission_id: int, body: ReleaseInput, db: DbSession) -> ReleaseInfo:
    sub = _load(db, submission_id)
    result = _require_completed(sub)
    name, note = _reviewer(body)
    gate = release_gate_for(db, sub)
    missing = [c for c in gate.checks if c.required and not c.satisfied and c.id not in body.confirmations]
    if missing:
        raise ApiError(409, "Confirm before release: " + " ".join(f"{c.label}: {c.detail}" for c in missing), "release_gate")
    result.release_status = "RELEASED"
    result.reviewed_by = name
    result.reviewed_at = utcnow()
    result.review_note = note
    append_log(
        sub, "Faculty sign-off",
        f"Released by {name} - faculty sign-off recorded; the report is no longer provisional"
        + (f". Note: {note}" if note else ".")
        + f" Confirmations: {', '.join(body.confirmations) or 'none required'}.",
    )
    db.commit()
    return ReleaseInfo.model_validate(report_meta.release_info(result))


@router.post("/api/results/{submission_id}/revoke", response_model=ReleaseInfo)
def revoke_result(submission_id: int, body: ReleaseInput, db: DbSession) -> ReleaseInfo:
    sub = _load(db, submission_id)
    result = _require_completed(sub)
    name, note = _reviewer(body)
    if (result.release_status or "PROVISIONAL") != "RELEASED":
        raise ApiError(409, f"Result {submission_id} is not released - nothing to revoke.", "not_released")
    result.release_status = "PROVISIONAL"
    result.reviewed_by = name
    result.reviewed_at = utcnow()
    result.review_note = note
    append_log(
        sub, "Faculty sign-off",
        f"Release revoked by {name} - the report is PROVISIONAL again (teacher review pending)"
        + (f". Note: {note}" if note else "."),
    )
    db.commit()
    return ReleaseInfo.model_validate(report_meta.release_info(result))


# --------------------------------------------------------------------------- #
# Simulated WhatsApp delivery + signed download links
# --------------------------------------------------------------------------- #
@router.post("/api/deliveries", response_model=list[DeliveryOut])
def create_deliveries(body: DeliveryInput, db: DbSession) -> list[DeliveryOut]:
    """SIMULATED: never sends anything. Records a delivery per submission with a masked
    recipient and a signed, expiring download link for the (rendered or cached) report PDF."""
    try:
        masked = report_meta.mask_recipient(body.recipient)
    except ValueError as exc:
        raise ApiError(422, f"Invalid recipient: {exc}.", "invalid_recipient") from exc
    ids = list(dict.fromkeys(body.submission_ids))
    subs = {}
    missing = []
    for sid in ids:
        sub = db.get(StudentSubmission, sid, options=[selectinload(StudentSubmission.result)])
        if sub is None or not visibility.is_staff_visible(sub):
            missing.append(sid)
        else:
            subs[sid] = sub
    if missing:
        raise ApiError(404, f"Submission(s) not found: {', '.join(map(str, missing))}.", "unknown_submission")
    not_ready = [sid for sid, sub in subs.items() if not result_view.is_completed(sub)]
    if not_ready:
        raise ApiError(
            409,
            f"Only COMPLETED results can be delivered; not ready: {', '.join(map(str, not_ready))}.",
            "invalid_state",
        )

    unreleased = [sid for sid, sub in subs.items() if sub.result.release_status != "RELEASED"]
    if unreleased:
        raise ApiError(409, "Release the report first; not released: " + ", ".join(map(str, unreleased)) + ".", "not_released")

    status = report_meta.delivery_status()
    rows: list[Delivery] = []
    for sid in ids:
        sub = subs[sid]
        pdf, _name = student_pdf(db, sub, history=[])
        token, expires = report_meta.new_download_token(sid)
        detail = report_meta.delivery_detail(status, expires)
        row = Delivery(
            submission_id=sid,
            channel=body.channel,
            recipient_masked=masked,
            template_name=report_meta.TEMPLATE_NAME,
            status=status,
            detail=detail,
            token_expires_at=report_meta.expiry_datetime(expires),
        )
        db.add(row)
        rows.append(row)
        append_log(
            sub, "Delivery",
            f"WhatsApp {status}: message NOT sent (simulated channel; template {report_meta.TEMPLATE_NAME} "
            f"pending Meta approval). Recipient {masked or 'not provided'}. Signed download link issued, expires "
            f"{report_meta.fmt_ist(report_meta.expiry_datetime(expires))}. Report PDF sha256 {sha256_bytes(pdf)}.",
        )
        logger.info("Simulated delivery for submission %s (%s) - nothing sent", sid, status)
    db.commit()
    return [DeliveryOut.model_validate(report_meta.delivery_out(row)) for row in rows]


@router.get("/api/deliveries", response_model=list[DeliveryOut])
def list_deliveries(db: DbSession, submission_id: int | None = None) -> list[DeliveryOut]:
    if submission_id is not None:
        _load(db, submission_id)
    visible = set(db.scalars(select(StudentSubmission.id).where(visibility.staff_visible_clause())).all())
    return [DeliveryOut.model_validate(d) for d in report_meta.deliveries_for(db, submission_id)
            if d["submission_id"] in visible]


@router.get(
    "/api/download/{token}",
    response_class=Response,
    responses={200: {"content": {PDF_MEDIA_TYPE: {}}}, 403: {"description": "bad_signature"},
               410: {"description": "link_expired"}},
)
def download(token: str, db: DbSession) -> Response:
    try:
        submission_id = report_meta.verify_download_token(token)
    except report_meta.DownloadTokenError as exc:
        raise ApiError(403 if exc.code == "bad_signature" else 410, str(exc), exc.code) from exc
    sub = _load(db, submission_id)
    if not result_view.is_completed(sub) or sub.result.release_status != "RELEASED":
        raise ApiError(409, "This report is no longer released.", "not_released")
    pdf, name = student_pdf(db, sub, history=[])
    return _attachment(pdf, name)


# --------------------------------------------------------------------------- #
# Students, history and dashboard filters
# --------------------------------------------------------------------------- #
@router.get("/api/students", response_model=list[StudentCard])
def list_students(
    db: DbSession,
    batch_id: int | None = None,
    rubric_id: int | None = None,
    urgency: UrgencyLit | None = None,
    topic: str | None = None,
    branch_id: int | None = None,
) -> list[StudentCard]:
    return _cards(_submissions(db, batch_id=batch_id, rubric_id=rubric_id, urgency=urgency, topic=topic,
                              branch_id=branch_id))


@router.get("/api/students/roster", response_model=StudentRoster)
def student_roster(
    db: DbSession,
    batch_id: int | None = None,
    rubric_id: int | None = None,
    demo: bool | None = None,
    urgency: UrgencyLit | None = None,
    topic: str | None = None,
    branch_id: int | None = None,
) -> StudentRoster:
    """One row per student (student_ref + is_demo) with the latest graded paper in scope, the change
    since the previous paper, urgency with its reasons, exam technique and logged actions.
    demo=false keeps real records only, demo=true synthetic ones only. urgency / topic narrow the
    rows only; summary and topics always describe the batch + test + demo scope."""
    topic = (topic or "").strip() or None
    return StudentRoster.model_validate(
        roster.build_roster(db, batch_id=batch_id, rubric_id=rubric_id, demo=demo, urgency=urgency, topic=topic,
                            branch_id=branch_id)
    )


@router.get("/api/students/{student_ref}/history", response_model=list[HistoryEntry])
def student_history(student_ref: str, db: DbSession, demo: bool | None = None) -> list[HistoryEntry]:
    """Every completed assessment of this student, oldest first; the newest is marked current.
    Real and synthetic demo records are never mixed: by default the real records are returned when
    any exist, else the demo ones; ?demo=true / ?demo=false picks explicitly."""
    if demo is None:
        demo = not report_meta.history_for(db, student_ref=student_ref, is_demo=False)
    entries = report_meta.history_for(db, student_ref=student_ref, is_demo=demo)
    if entries:
        entries[-1]["current"] = True
    return [HistoryEntry.model_validate(e) for e in entries]


@router.get("/api/filters", response_model=DashboardFilters)
def dashboard_filters(db: DbSession) -> DashboardFilters:
    batches = [result_view.batch_out(b) for b in db.scalars(select(Batch).order_by(Batch.id)).all()]
    used: dict[int, set[int]] = {}
    for rubric_id, batch_id in db.execute(
        select(StudentSubmission.rubric_id, StudentSubmission.batch_id).distinct()
        .where(visibility.staff_visible_clause())
    ).all():
        used.setdefault(rubric_id, set()).add(batch_id)
    tests = []
    for rubric_id in sorted(used):
        rubric = db.get(Rubric, rubric_id)
        if rubric is None:
            continue
        ref = result_view.rubric_ref(rubric)
        tests.append(TestOption(rubric_id=rubric.id, name=rubric.name, version=rubric.version, status=ref.status,
                                batch_ids=sorted(used[rubric_id])))
    topics: dict[str, str] = {}
    for topic_mastery in db.scalars(
        select(EvaluationResult.topic_mastery)
        .join(StudentSubmission, EvaluationResult.submission_id == StudentSubmission.id)
        .where(StudentSubmission.status == SubmissionStatus.COMPLETED, visibility.staff_visible_clause())
    ).all():
        for tm in topic_mastery or []:
            if isinstance(tm, dict) and str(tm.get("topic") or "").strip():
                name = " ".join(str(tm["topic"]).split())
                topics.setdefault(name.casefold(), name)
    return DashboardFilters(
        batches=batches,
        tests=tests,
        urgencies=list(URGENCIES),
        topics=sorted(topics.values(), key=str.casefold),
    )

