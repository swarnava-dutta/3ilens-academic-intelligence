"""Read-side assembly of API shapes from ORM rows (main.py and the PDF renderer share it).

build_result merge order: base fields, then provenance.result_extras, then
report_meta.result_extras, then analytics.result_extras - its topic_mastery,
roi_recommendations and question_evaluations replace the stored lists - and finally the four
GUARDED extension hooks (llm_route, patterns, outcomes, voice). A guarded hook that raises is
logged and replaced by its default payload, so a bug in one never breaks the core report.
"""
from __future__ import annotations

import logging
import re
from collections.abc import Callable
from typing import Any, get_args

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.engine.result import IteratorResult, SimpleResultMetaData
from sqlalchemy.orm import Session, selectinload

import analytics
import attempt_scope
import hashing
import llm_route
import outcomes
import patterns
import provenance
import report_meta
import voice
from config import get_settings
from database import (
    Batch,
    EvaluationResult,
    EvaluationVersion,
    Institution,
    ModelInvocation,
    OcrReview,
    Rubric,
    StudentSubmission,
    SubmissionStatus,
)
from errors import ApiError
from schemas import (
    LANGUAGE_HINTS,
    BatchOut,
    CohortPatterns,
    HistoryEntry,
    InstitutionOut,
    InterventionRecordOut,
    LlmRoute,
    ProcessingLogEntry,
    ResultOut,
    ResultPendingOut,
    ReviewReasonLit,
    RubricOut,
    RubricRef,
    StudentCard,
    StudentPatterns,
    SubmissionOut,
    VoiceInfo,
)
from sittings import is_completed

logger = logging.getLogger("3ilens.result_view")


def student_result(out: ResultOut) -> ResultOut:
    """Keep marks and chosen answers while removing worked marking details."""
    return out.model_copy(update={"question_evaluations": [
        q.model_copy(update={"marking_breakdown": [], "marking_note": None, "evidence": ""})
        for q in out.question_evaluations
    ]})

REVIEW_REASONS: tuple[str, ...] = get_args(ReviewReasonLit)


def guarded(name: str, hook: Callable[[], dict[str, Any]], default: Callable[[], dict[str, Any]]) -> dict[str, Any]:
    """Run an extension read-side hook; on any exception log it and use the default payload."""
    try:
        out = hook()
        if not isinstance(out, dict):
            raise TypeError(f"{name} returned {type(out).__name__}, expected dict")
        return out
    except Exception:  # noqa: BLE001 - a hook bug must never break the core report
        logger.exception("Extension hook %s failed - using its default payload", name)
        return default()


def institution_out(institution: Institution) -> InstitutionOut:
    return InstitutionOut(id=institution.id, name=institution.name)


def batch_out(batch: Batch) -> BatchOut:
    settings = get_settings()
    exam_date, assumed = analytics.exam_date_for(batch)
    days = analytics.days_to_exam(batch)
    return BatchOut(
        id=batch.id,
        name=batch.name,
        exam_type=batch.exam_type,
        exam=batch.exam or settings.default_exam,
        exam_date=exam_date,
        exam_date_assumed=assumed,
        days_to_exam=days,
        strategy_mode=analytics.strategy_mode_for(days),
        faculty_lead=batch.faculty_lead or None,
        branch_id=batch.branch_id,
        branch_name=batch.branch.name if batch.branch else None,
        faculty_id=batch.faculty_id,
    )


def _rubric_status(rubric: Rubric) -> str:
    return rubric.status if rubric.status in ("AUTHOR_DRAFT", "FACULTY_APPROVED") else "AUTHOR_DRAFT"


def _rubric_hash(rubric: Rubric) -> str:
    return rubric.rubric_hash or hashing.rubric_hash(rubric.content or {})


def rubric_ref(rubric: Rubric) -> RubricRef:
    return RubricRef(
        id=rubric.id,
        version=rubric.version,
        name=rubric.name,
        total_marks=rubric.total_marks,
        status=_rubric_status(rubric),
        rubric_hash=_rubric_hash(rubric),
        source="saved_test" if getattr(rubric, "source", None) == "saved_test" else "drafted",
    )


def rubric_out(rubric: Rubric) -> RubricOut:
    return RubricOut(
        id=rubric.id,
        version=rubric.version,
        name=rubric.name,
        total_marks=rubric.total_marks,
        content=rubric.content,
        status=_rubric_status(rubric),
        rubric_hash=_rubric_hash(rubric),
        parent_id=rubric.parent_id,
        change_note=rubric.change_note,
        created_at=rubric.created_at,
    )


def _language_hints(sub: StudentSubmission) -> list[str]:
    hints = [h for h in (sub.language_hints or []) if h in LANGUAGE_HINTS]
    return hints or ["en"]


def _review_reason(sub: StudentSubmission) -> str | None:
    """The stored hold reason of a held sheet (None for any other status or an unknown code)."""
    reason = getattr(sub, "review_reason", None)
    if sub.status != SubmissionStatus.HUMAN_REVIEW_REQUIRED or reason not in REVIEW_REASONS:
        return None
    return reason


def submission_out(sub: StudentSubmission) -> SubmissionOut:
    settings = get_settings()
    result = sub.result
    completed = sub.status == SubmissionStatus.COMPLETED and result is not None
    urgency = pct = None
    if completed and result.total_marks:
        urgency, _reasons, pct = analytics.result_urgency(result)
    return SubmissionOut(
        id=sub.id,
        student_name=sub.student_name,
        original_filename=sub.original_filename,
        status=sub.status,
        ocr_confidence=sub.ocr_confidence,
        created_at=sub.created_at,
        updated_at=sub.updated_at,
        error_message=sub.error_message,
        current_step=sub.current_step,
        is_demo=bool(sub.is_demo),
        total_score=result.total_score if completed else None,
        total_marks=result.total_marks if completed else sub.rubric.total_marks,
        rubric_id=sub.rubric_id,
        rubric_hash=sub.rubric.rubric_hash,
        batch_id=sub.batch_id,
        file_sha256=sub.file_hash,
        file_size=sub.file_size,
        page_count=sub.page_count,
        language_hints=_language_hints(sub),
        student_ref=hashing.student_key(sub),
        intake_batch_id=sub.intake_batch_id,
        attempts=int(sub.attempts or 0),
        max_attempts=settings.max_job_attempts,
        last_error_code=sub.last_error_code,
        flagged_pages=list(sub.flagged_pages or []),
        ocr_cache_hit=bool(sub.ocr_cache_hit),
        urgency=urgency,
        percentage=pct,
        started_at=sub.started_at,
        completed_at=sub.completed_at,
        release_status=(result.release_status or "PROVISIONAL") if completed else None,
        llm_cost_inr=result.llm_cost_inr if completed else None,
        input_kind=sub.input_kind or "document",
        audio_seconds=sub.audio_seconds,
        voice_question=sub.voice_question,
        detected_languages=[str(code) for code in (sub.detected_languages or [])],
        review_reason=_review_reason(sub),
        origin=sub.origin or "staff",
        shared_with_institute=bool(sub.shared_with_institute),
        test_id=sub.test_id,
        assignment_id=sub.assignment_id,
        self_reported_started_at=sub.self_reported_started_at,
        self_reported_finished_at=sub.self_reported_finished_at,
        test_conditions=sub.test_conditions,
        low_confidence_answers=int(sub.low_confidence_answers or 0),
        partial_attempt=bool(completed and attempt_scope.is_partial_result(result)),
    )


_OLD_MASTERY = re.compile(r"(\d+(?:\.\d+)?)% mastery\b")


def _reworded(sub: StudentSubmission, entry: dict) -> dict:
    """Older stored log lines in today's wording (read time only, the stored log is not changed):
    the Persistence line's rounded '56% mastery' becomes the report's 1-decimal share of the total."""
    message = str(entry.get("message") or "")
    result = getattr(sub, "result", None)
    if entry.get("step") == "Persistence" and _OLD_MASTERY.search(message) and result is not None:
        try:
            total, score = float(result.total_marks or 0), float(result.total_score or 0)
        except (TypeError, ValueError):
            total = 0.0
        if total > 0:
            message = _OLD_MASTERY.sub(f"{score / total * 100.0:.1f}% of the total", message)
    return {**entry, "message": message} if message != entry.get("message") else entry


def processing_log(sub: StudentSubmission) -> list[ProcessingLogEntry]:
    entries: list[ProcessingLogEntry] = []
    for entry in sub.processing_log or []:
        try:
            entries.append(ProcessingLogEntry.model_validate(_reworded(sub, entry) if isinstance(entry, dict) else entry))
        except ValidationError:
            continue
    return entries


def pending_detail(sub: StudentSubmission) -> str:
    if sub.status == SubmissionStatus.PENDING:
        return "Queued for processing."
    if sub.status == SubmissionStatus.PROCESSING:
        return f"Processing - {sub.current_step}."
    if sub.status == SubmissionStatus.HUMAN_REVIEW_REQUIRED:
        return sub.error_message or "OCR confidence is below the threshold - awaiting faculty review."
    if sub.status == SubmissionStatus.FAILED:
        return sub.error_message or "Processing failed."
    return "The result is not available yet."


def pending_out(sub: StudentSubmission) -> ResultPendingOut:
    return ResultPendingOut(
        status=sub.status,
        detail=pending_detail(sub),
        submission=submission_out(sub),
        processing_log=processing_log(sub),
    )


def get_submission(db: Session, submission_id: int) -> StudentSubmission:
    """The submission with its result and rubric loaded; 404 not_found when there is none."""
    sub = db.get(
        StudentSubmission,
        submission_id,
        options=[selectinload(StudentSubmission.result), selectinload(StudentSubmission.rubric)],
    )
    if sub is None:
        raise ApiError(404, f"Submission {submission_id} not found.", "not_found")
    return sub


def build_result(db: Session, sub: StudentSubmission, *, history: list[HistoryEntry] | None = None) -> ResultOut:
    """The full Result for a COMPLETED submission (caller checks status and sub.result)."""
    result = sub.result
    assert result is not None, "build_result needs a completed submission"
    return build_result_for(db, sub, result, history=history)


class _ReportReads:
    """Reuse invocation inputs within one report without changing the extension hooks.

    Only the exact all-run, latest-run and voice-mapping invocation queries are served from
    loaded rows. Every other operation goes to the original session. No data survives the build.
    """

    def __init__(self, db: Session, sub: StudentSubmission):
        self.db = db
        self.sub = sub
        self.start = provenance.run_start(sub)
        self.all_query = select(ModelInvocation).where(ModelInvocation.submission_id == sub.id)
        self.latest_query = self.all_query.where(ModelInvocation.created_at >= self.start) if self.start else self.all_query
        self.mapping_query = select(ModelInvocation.id).where(
            ModelInvocation.submission_id == sub.id, ModelInvocation.purpose == "voice_mapping"
        ).limit(1)
        self.all_key = self._key(self.all_query.order_by(ModelInvocation.id))
        self.latest_key = self._key(self.latest_query.order_by(ModelInvocation.id))
        self.mapping_key = self._key(self.mapping_query)
        self.rows: list[ModelInvocation] | None = None

    @staticmethod
    def _key(statement):
        columns = getattr(statement, "column_descriptions", ())
        if not columns or not all(column.get("entity") is ModelInvocation for column in columns):
            return None
        compiled = statement.compile()
        return str(compiled), compiled.params

    def _rows(self) -> list[ModelInvocation]:
        if self.rows is None:
            self.rows = provenance.invocations_for(self.db, self.sub.id)
        return self.rows

    def scalars(self, statement, *args, **kwargs):
        if not args and not kwargs:
            key = self._key(statement)
            all_runs = key == self.all_key
            if all_runs or key == self.latest_key:
                rows = self._rows()
                if not all_runs and self.start is not None:
                    rows = [row for row in rows if row.created_at >= self.start]
                return IteratorResult(SimpleResultMetaData(["ModelInvocation"]), iter((row,) for row in rows)).scalars()
        return self.db.scalars(statement, *args, **kwargs)

    def scalar(self, statement, *args, **kwargs):
        if not args and not kwargs and self._key(statement) == self.mapping_key:
            return next((row.id for row in self._rows() if row.purpose == "voice_mapping"), None)
        return self.db.scalar(statement, *args, **kwargs)

    def __getattr__(self, name):
        return getattr(self.db, name)


def _report_meta_extras(db: Session, *, sub: StudentSubmission, result: EvaluationResult, rubric: Rubric,
                        batch: Batch, institution: Institution, history: list[HistoryEntry] | None) -> dict[str, Any]:
    if history is None:
        return report_meta.result_extras(db, sub=sub, result=result, rubric=rubric, batch=batch, institution=institution)
    return {
        "report_meta": {
            "run_id": report_meta.run_id_for(sub, result),
            "institution": {"id": institution.id, "name": institution.name},
            "batch": batch_out(batch).model_dump(),
            "executed_at": result.created_at or report_meta.utcnow(),
            "timezone": report_meta.REPORT_TIMEZONE,
            "student_ref": hashing.student_key(sub),
            "is_demo": bool(sub.is_demo),
        },
        "release": report_meta.release_info(result),
        "history": history,
        "deliveries": report_meta.deliveries_for(db, sub.id),
    }


def build_result_for(
    db: Session, sub: StudentSubmission, result: EvaluationResult, *, rubric: Rubric | None = None,
    history: list[HistoryEntry] | None = None,
) -> ResultOut:
    """Assemble a Result for `result`: either sub.result or a transient (never saved) row rebuilt
    from an archived evaluation version (archived_result). Merge order: base fields, provenance,
    report_meta, then analytics LAST (its topic_mastery / roi_recommendations /
    question_evaluations replace the stored lists)."""
    breakdown = result.cost_breakdown if isinstance(result.cost_breakdown, dict) else {}
    if not sub.is_demo and (voice.is_voice(sub) or result.llm_cost_inr is None or not isinstance(breakdown.get("calls"), int)):
        db = _ReportReads(db, sub)
    rubric = rubric or sub.rubric
    batch = sub.batch
    institution = batch.institution
    payload: dict[str, Any] = {
        "submission": submission_out(sub),
        "total_score": result.total_score,
        "total_marks": result.total_marks,
        "overall_mastery": result.overall_mastery,
        "ocr_confidence": sub.ocr_confidence,
        "topic_mastery": result.topic_mastery or [],
        "roi_recommendations": result.roi_recommendations or [],
        "strengths_gaps": result.strengths_gaps or {"strengths": [], "gaps": []},
        "question_evaluations": result.question_evaluations or [],
        "processing_log": processing_log(sub),
        "rubric": rubric_ref(rubric),
    }
    payload.update(provenance.result_extras(db, sub=sub, result=result, rubric=rubric))
    payload.update(
        _report_meta_extras(db, sub=sub, result=result, rubric=rubric, batch=batch, institution=institution, history=history)
    )
    payload.update(
        analytics.result_extras(db, sub=sub, result=result, rubric=rubric, batch=batch, institution=institution,
                                median_memo={})
    )
    payload.update(extension_result_extras(db, sub=sub, result=result, rubric=rubric))
    reviews = db.scalars(select(OcrReview).where(OcrReview.submission_id == sub.id,
                                               OcrReview.created_at >= result.created_at))
    confirmed = {n for review in reviews for n in (review.after or {}).get("confirmed_questions", [])}
    payload["question_evaluations"] = [dict(q, review_confirmed=q["question"] in confirmed)
                                       for q in payload["question_evaluations"]]
    return ResultOut.model_validate(payload)


def extension_result_extras(
    db: Session, *, sub: StudentSubmission, result: EvaluationResult, rubric: Rubric
) -> dict[str, Any]:
    """The four guarded extension hooks, in contract order. Each payload is validated inside its
    guard, so a malformed payload falls back to the default as well."""
    out: dict[str, Any] = {}
    out.update(guarded(
        "llm_route.result_extras",
        lambda: {"llm_routes": [
            LlmRoute.model_validate(r).model_dump()
            for r in llm_route.result_extras(db, sub=sub, result=result, rubric=rubric)["llm_routes"]
        ]},
        lambda: {"llm_routes": []},
    ))
    out.update(guarded(
        "patterns.result_extras",
        lambda: {"patterns": StudentPatterns.model_validate(
            patterns.result_extras(db, sub=sub, result=result, rubric=rubric)["patterns"]
        ).model_dump()},
        lambda: {"patterns": patterns.empty_student_patterns()},
    ))
    out.update(guarded(
        "outcomes.result_extras",
        lambda: {"interventions": [
            InterventionRecordOut.model_validate(r).model_dump()
            for r in outcomes.result_extras(db, sub=sub, result=result)["interventions"]
        ]},
        lambda: {"interventions": []},
    ))
    out.update(guarded(
        "voice.result_extras",
        lambda: {"voice": (
            VoiceInfo.model_validate(info).model_dump()
            if (info := voice.result_extras(db, sub=sub)["voice"]) is not None else None
        )},
        lambda: {"voice": None},
    ))
    return out


def cohort_patterns(db: Session, *, pairs: list[tuple[Any, Any]], rubrics: dict[int, Rubric]) -> dict[str, Any]:
    """Guarded patterns.cohort_extras -> a validated CohortPatterns dict (default on any error)."""
    return guarded(
        "patterns.cohort_extras",
        lambda: {"patterns": CohortPatterns.model_validate(
            patterns.cohort_extras(db, pairs=pairs, rubrics=rubrics)["patterns"]
        ).model_dump()},
        lambda: {"patterns": patterns.empty_cohort_patterns()},
    )["patterns"]


# --------------------------------------------------------------------------- #
# Archived (superseded) evaluation versions
# --------------------------------------------------------------------------- #
def find_version(db: Session, sub: StudentSubmission, version: int) -> EvaluationVersion | None:
    return db.scalar(
        select(EvaluationVersion)
        .where(EvaluationVersion.submission_id == sub.id, EvaluationVersion.version == version)
        .order_by(EvaluationVersion.id.desc())
        .limit(1)
    )


def archived_result(
    db: Session, archived: EvaluationVersion, sub: StudentSubmission
) -> tuple[EvaluationResult, Rubric]:
    """A transient EvaluationResult (never added to the session) rebuilt from an archived
    version's payload, plus the rubric it was graded against."""
    payload = archived.payload or {}
    rubric = (db.get(Rubric, archived.rubric_id) if archived.rubric_id is not None else None) or sub.rubric
    total_marks = float(payload.get("total_marks") or archived.total_marks or 0)
    score = payload.get("total_score")
    total_score = float(score if score is not None else archived.total_score)
    mastery = payload.get("overall_mastery")
    result = EvaluationResult(
        total_score=total_score,
        total_marks=total_marks,
        overall_mastery=float(
            mastery if mastery is not None else (round(total_score / total_marks * 100, 1) if total_marks else 0.0)
        ),
        topic_mastery=list(payload.get("topic_mastery") or []),
        roi_recommendations=list(payload.get("roi_recommendations") or []),
        strengths_gaps=payload.get("strengths_gaps") or {"strengths": [], "gaps": []},
        question_evaluations=list(payload.get("question_evaluations") or []),
        summary=payload.get("summary"),
        teaching_nudges=list(payload.get("teaching_nudges") or []),
        confusions=list(payload.get("confusions") or []),
        rubric_id=rubric.id,
        rubric_hash=archived.rubric_hash or rubric.rubric_hash,
        version=archived.version or 1,
        release_status=archived.release_status or "PROVISIONAL",
    )
    result.created_at = archived.created_at
    return result, rubric


def superseded_label(db: Session, archived: EvaluationVersion) -> str:
    """'rubric v2' style name of whatever replaced an archived version."""
    if archived.superseded_by_rubric_id is not None:
        rubric = db.get(Rubric, archived.superseded_by_rubric_id)
        if rubric is not None:
            return f"rubric {rubric.version}"
    return "a newer evaluation"


# --------------------------------------------------------------------------- #
# Student cards (GET /api/students and the cohort PDF)
# --------------------------------------------------------------------------- #
def _topic_points(result: EvaluationResult) -> list[dict[str, Any]]:
    points = []
    for tm in result.topic_mastery or []:
        if not isinstance(tm, dict) or not tm.get("topic"):
            continue
        try:
            mastery = float(tm.get("mastery") or 0)
        except (TypeError, ValueError):
            mastery = 0.0
        points.append({"topic": str(tm["topic"]), "subject": str(tm.get("subject") or ""), "mastery": mastery})
    return points


def student_card(sub: StudentSubmission, *, batches: dict[int, BatchOut] | None = None) -> StudentCard:
    """A StudentCard. Non-completed rows carry their status with nulls and empty lists."""
    cache = batches if batches is not None else {}
    if sub.batch_id not in cache:
        cache[sub.batch_id] = batch_out(sub.batch)
    base: dict[str, Any] = {
        "submission_id": sub.id,
        "student_name": sub.student_name,
        "student_ref": hashing.student_key(sub),
        "batch": cache[sub.batch_id],
        "test": rubric_ref(sub.rubric),
        "status": sub.status,
        "total_marks": sub.rubric.total_marks,
        "is_demo": bool(sub.is_demo),
        "created_at": sub.created_at,
        "input_kind": sub.input_kind or "document",
    }
    if not is_completed(sub):
        return StudentCard.model_validate(base)
    result = sub.result
    assert result is not None
    urgency, reasons, pct = analytics.result_urgency(result)
    base["urgency_reasons"] = reasons
    sg = analytics.card_strengths_gaps(result, sub.rubric)  # topic-level lines, never one per MCQ
    return StudentCard.model_validate(
        {
            **base,
            "score": float(result.total_score),
            "total_marks": float(result.total_marks),
            "percentage": pct,
            "urgency": urgency,
            "strengths": [str(s) for s in (sg.get("strengths") or [])][:2],
            "gaps": [str(g) for g in (sg.get("gaps") or [])][:2],
            "nudges": analytics.nudges_for(result),
            "topic_mastery": _topic_points(result),
            "top_focus": analytics.focus_items(result=result, rubric=sub.rubric, batch=sub.batch, limit=3),
            "release_status": result.release_status or "PROVISIONAL",
        }
    )
