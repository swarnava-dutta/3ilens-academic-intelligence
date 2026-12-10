"""SQLite persistence - the local stand-in for the "Governed Results Store" (Amazon RDS).

The engine is built lazily from get_settings().database_url and rebuilt automatically when
that URL changes (tests point DATABASE_URL at a temp file per test).

Schema evolution: init_db() runs create_all() (new tables) and then _ensure_columns(), an
idempotent SQLite migration that adds the newer nullable columns to databases created by
older builds (PRAGMA table_info + ALTER TABLE ADD COLUMN + CREATE INDEX IF NOT EXISTS).
An old test_assignments table with a NOT NULL batch is rebuilt once in a transaction, keeping ids.
Read code treats NULL in those columns as the documented default.
"""
from __future__ import annotations

import logging
import threading
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
    text,
)
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker, validates
from sqlalchemy.schema import CreateTable
from sqlalchemy.types import TypeDecorator

from config import get_settings

logger = logging.getLogger("3ilens.database")


class SubmissionStatus(StrEnum):
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    HUMAN_REVIEW_REQUIRED = "HUMAN_REVIEW_REQUIRED"


class RubricStatus(StrEnum):
    AUTHOR_DRAFT = "AUTHOR_DRAFT"
    FACULTY_APPROVED = "FACULTY_APPROVED"


class ReleaseStatus(StrEnum):
    PROVISIONAL = "PROVISIONAL"
    RELEASED = "RELEASED"


# StudentSubmission.input_kind (NULL reads as INPUT_DOCUMENT).
INPUT_DOCUMENT = "document"
INPUT_VOICE = "voice"


# India has no DST, so a fixed +05:30 offset is exact (and needs no tzdata on Windows).
IST = timezone(timedelta(hours=5, minutes=30), "IST")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def utc_iso(dt: datetime | None = None) -> str:
    """ISO-8601 UTC timestamp with a trailing Z (used in processing_log entries)."""
    dt = (dt or utcnow()).astimezone(timezone.utc)
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def ist_today() -> date:
    return datetime.now(IST).date()


class UTCDateTime(TypeDecorator):
    """Stores naive UTC in SQLite, always hands back timezone-aware UTC datetimes."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


class Base(DeclarativeBase):
    pass


def _default_exam() -> str:
    return get_settings().default_exam


# --------------------------------------------------------------------------- #
# Models (spec Section 4, extended for the demo UI)
# --------------------------------------------------------------------------- #
class Institution(Base):
    __tablename__ = "institutions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)

    batches: Mapped[list[Batch]] = relationship(back_populates="institution")


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    exam_type: Mapped[str] = mapped_column(String(100))
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    # NULL exam -> settings.default_exam. NULL exam_date -> settings.default_exam_date, reported
    # to the UI as an *assumed* date (Batch.exam_date_assumed); PATCH /api/batches sets a real one.
    exam: Mapped[str | None] = mapped_column(String(50), nullable=True, default=_default_exam)
    exam_date: Mapped[str | None] = mapped_column(String(10), nullable=True)  # ISO date
    faculty_lead: Mapped[str | None] = mapped_column(String(120), nullable=True)  # free text (no users table)
    branch_id: Mapped[int | None] = mapped_column(ForeignKey("branches.id"), nullable=True, index=True)
    faculty_id: Mapped[int | None] = mapped_column(ForeignKey("staff.id"), nullable=True, index=True)

    institution: Mapped[Institution] = relationship(back_populates="batches")
    branch: Mapped[Branch | None] = relationship(lazy="joined")


class Branch(Base):
    __tablename__ = "branches"

    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    city: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Staff(Base):
    __tablename__ = "staff"
    __table_args__ = (UniqueConstraint("institution_id", "email", name="uq_staff_institution_email"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"), index=True)
    branch_id: Mapped[int | None] = mapped_column(ForeignKey("branches.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160))
    role: Mapped[str] = mapped_column(String(32))
    subjects: Mapped[list[str]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    @validates("email")
    def _email(self, _key: str, value: str) -> str:
        return value.strip().lower()


class Rubric(Base):
    __tablename__ = "rubrics"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    version: Mapped[str] = mapped_column(String(50))
    content: Mapped[dict[str, Any]] = mapped_column(JSON)
    total_marks: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    rubric_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)  # hashing.rubric_hash(content)
    status: Mapped[str | None] = mapped_column(String(32), nullable=True, default=RubricStatus.AUTHOR_DRAFT)
    parent_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # previous version (rubric_store)
    change_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # saved_test: the answer key of a saved question-bank test (its bank answers, practice_tests._rubric);
    # NULL: drafted from an uploaded paper or key
    source: Mapped[str | None] = mapped_column(String(16), nullable=True)


class StudentSubmission(Base):
    __tablename__ = "student_submissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_name: Mapped[str] = mapped_column(String(120))
    file_path: Mapped[str] = mapped_column(String(1024), default="")  # internal only - never sent to the UI
    original_filename: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(32), default=SubmissionStatus.PENDING, index=True)
    ocr_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    current_step: Mapped[str] = mapped_column(String(100), default="Queued")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    processing_log: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=lambda: [])
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id"))
    rubric_id: Mapped[int] = mapped_column(ForeignKey("rubrics.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    # --- custody / intake (FR-1.x, FR-2.5) -------------------------------------------------
    file_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)  # SHA-256 at ingestion
    file_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    language_hints: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, default=lambda: ["en"])
    student_ref: Mapped[str | None] = mapped_column(String(160), nullable=True, index=True)
    intake_batch_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    # --- worker ------------------------------------------------------------------------------
    attempts: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    last_error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # why a HUMAN_REVIEW_REQUIRED sheet is held (schemas.ReviewReasonLit); None otherwise
    review_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    flagged_pages: Mapped[list[int] | None] = mapped_column(JSON, nullable=True, default=lambda: [])
    page_confidences: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True, default=lambda: [])
    ocr_cache_hit: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    custody_verified: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    # --- voice answers (FR-2.8) ------------------------------------------------------------
    input_kind: Mapped[str | None] = mapped_column(String(16), nullable=True, default=INPUT_DOCUMENT)
    audio_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    voice_question: Mapped[int | None] = mapped_column(Integer, nullable=True)  # per-question recording
    detected_languages: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, default=lambda: [])
    origin: Mapped[str | None] = mapped_column(String(16), nullable=True)
    shared_with_institute: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    test_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    assignment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    self_reported_started_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    self_reported_finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    test_conditions: Mapped[str | None] = mapped_column(String(300), nullable=True)
    low_confidence_answers: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)

    batch: Mapped[Batch] = relationship()
    rubric: Mapped[Rubric] = relationship()
    result: Mapped[EvaluationResult | None] = relationship(
        back_populates="submission", uselist=False, cascade="all, delete-orphan"
    )


def append_log(sub: StudentSubmission, step: str, message: str) -> None:
    """Append a {step, message, timestamp} entry (re-assigned so the JSON column is flagged dirty)."""
    entry = {"step": step, "message": message, "timestamp": utc_iso()}
    sub.processing_log = [*(sub.processing_log or []), entry]


class EvaluationResult(Base):
    __tablename__ = "evaluation_results"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Stays UNIQUE: a re-run archives the current row into evaluation_versions first.
    submission_id: Mapped[int] = mapped_column(ForeignKey("student_submissions.id"), unique=True)
    total_score: Mapped[float] = mapped_column(Float)
    total_marks: Mapped[float] = mapped_column(Float)
    overall_mastery: Mapped[float] = mapped_column(Float)
    topic_mastery: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    roi_recommendations: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    strengths_gaps: Mapped[dict[str, Any]] = mapped_column(JSON)
    question_evaluations: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    # --- narrative (AI call 2, FR-3.2) ------------------------------------------------------
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    teaching_nudges: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True, default=lambda: [])
    confusions: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True, default=lambda: [])
    # --- versioning / release / cost -----------------------------------------------------------
    rubric_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rubric_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    version: Mapped[int | None] = mapped_column(Integer, nullable=True, default=1)
    release_status: Mapped[str | None] = mapped_column(String(32), nullable=True, default=ReleaseStatus.PROVISIONAL)
    reviewed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    llm_cost_inr: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_breakdown: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)  # {ocr_inr, evaluation_inr, other_inr}

    submission: Mapped[StudentSubmission] = relationship(back_populates="result")


class OcrCache(Base):
    """FR-2.5: OCR output keyed by file SHA-256 + rubric question list + model + prompt version."""

    __tablename__ = "ocr_cache"

    id: Mapped[int] = mapped_column(primary_key=True)
    cache_key: Mapped[str] = mapped_column(String(64), unique=True)
    file_hash: Mapped[str] = mapped_column(String(64), index=True)
    institution_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rubric_questions_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    language_hints: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    ocr_result: Mapped[dict[str, Any]] = mapped_column(JSON)  # OcrResult.model_dump(mode="json")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    hit_count: Mapped[int] = mapped_column(Integer, default=0)
    last_hit_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class ModelInvocation(Base):
    """One row per provider call (or OCR cache hit): tokens, latency, cost. Never prompt text."""

    __tablename__ = "model_invocations"

    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    batch_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    submission_id: Mapped[int | None] = mapped_column(
        ForeignKey("student_submissions.id"), nullable=True, index=True
    )
    purpose: Mapped[str] = mapped_column(String(32))  # ocr | evaluation | consistency | rubric_parse
    provider: Mapped[str] = mapped_column(String(32))
    model_requested: Mapped[str] = mapped_column(String(100))
    model_served: Mapped[str | None] = mapped_column(String(100), nullable=True)
    request_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_creation_input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_read_input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    image_count: Mapped[int] = mapped_column(Integer, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(32), default="ok")  # ok | error | refusal | cache_hit
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fell_back: Mapped[bool] = mapped_column(Boolean, default=False)
    cost_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_inr: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class EvaluationVersion(Base):
    """An archived (superseded) EvaluationResult - written by results_store.archive_current_result."""

    __tablename__ = "evaluation_versions"

    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("student_submissions.id"), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    rubric_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rubric_version: Mapped[str | None] = mapped_column(String(50), nullable=True)
    rubric_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    total_score: Mapped[float] = mapped_column(Float)
    total_marks: Mapped[float] = mapped_column(Float)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON)  # ReportPayload fields + summary/nudges/confusions
    release_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)  # of the archived result
    superseded_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True, default=utcnow)
    superseded_by_rubric_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class OcrReview(Base):
    """Faculty OCR review actions (approve / correct / rescan) - FR-2.4 human-in-the-loop."""

    __tablename__ = "ocr_reviews"

    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("student_submissions.id"), index=True)
    reviewer: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(16))  # approve | correct | rescan
    before: Mapped[Any] = mapped_column(JSON, nullable=True)
    after: Mapped[Any] = mapped_column(JSON, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Delivery(Base):
    """A (simulated) report delivery. WhatsApp is never really sent in this PoC."""

    __tablename__ = "deliveries"

    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("student_submissions.id"), index=True)
    channel: Mapped[str] = mapped_column(String(32))
    recipient_masked: Mapped[str | None] = mapped_column(String(64), nullable=True)
    template_name: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(40))  # BLOCKED_TEMPLATE_PENDING | SIMULATED_NOT_SENT
    detail: Mapped[str] = mapped_column(Text, default="")
    token_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class InterventionRecord(Base):
    """FR-4.13: a teaching action applied to a student's topic, measured against a later test."""

    __tablename__ = "intervention_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    institution_id: Mapped[int] = mapped_column(Integer, index=True)
    batch_id: Mapped[int] = mapped_column(Integer, index=True)
    # The baseline result the action responds to.
    submission_id: Mapped[int] = mapped_column(ForeignKey("student_submissions.id"), index=True)
    student_ref: Mapped[str] = mapped_column(String(160), index=True)
    student_name: Mapped[str] = mapped_column(String(120))
    topic: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(32))  # nudge | study_focus | class_intervention | custom
    action: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(16), default="faculty")  # ai | template | faculty
    applied_by: Mapped[str] = mapped_column(String(120))
    applied_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    compliance: Mapped[float | None] = mapped_column(Float, nullable=True)  # 0-1
    baseline_mastery: Mapped[float | None] = mapped_column(Float, nullable=True)  # captured at record time
    predicted_gain_pct: Mapped[float | None] = mapped_column(Float, nullable=True)  # effort model, at record time
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    retest_test_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class ApiKey(Base):
    """FR-5.10: LMS export keys. Only the SHA-256 of the secret is stored; it is shown once."""

    __tablename__ = "api_keys"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    prefix: Mapped[str] = mapped_column(String(16))  # first 8 characters of the secret, for display
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256 hex of the full secret
    institution_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # NULL = all institutions
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    use_count: Mapped[int] = mapped_column(Integer, default=0)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class BankPaper(Base):
    """A past paper in the question bank (question_bank.ingest): one row per (slug, language)."""

    __tablename__ = "bank_papers"
    __table_args__ = (UniqueConstraint("slug", "language"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80))  # "neet-2018", "aipmt-2010-prelims"
    language: Mapped[str] = mapped_column(String(20))  # English | Hindi (as printed on the cover)
    title: Mapped[str] = mapped_column(String(120))
    exam: Mapped[str] = mapped_column(String(10))  # NEET | AIPMT
    year: Mapped[int] = mapped_column(Integer, index=True)
    held_on: Mapped[str | None] = mapped_column(String(10), nullable=True)  # ISO date
    file_sha256: Mapped[str] = mapped_column(String(64), unique=True)
    source_name: Mapped[str] = mapped_column(String(255))
    source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    question_count: Mapped[int] = mapped_column(Integer, default=0)
    warnings: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


POOL_INDEX_COLUMNS = (
    "section", "out_of_syllabus", "bonus", "chapter", "difficulty", "paper_id", "qid", "answer", "content_hash",
    "solution_note", "needs_review",
)


class BankQuestion(Base):
    """One past-paper MCQ. Its PNGs live under settings.artifact_dir (paths stored relative)."""

    __tablename__ = "bank_questions"
    __table_args__ = (
        UniqueConstraint("paper_id", "number"),
        # question_bank.mock_test's pool query: its filters first, then every other column it reads, so
        # it never reads the wide rows (10,000 questions: a 180-question draw, p95 95 ms -> 36 ms).
        Index("ix_bank_questions_pool", *POOL_INDEX_COLUMNS),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    paper_id: Mapped[int] = mapped_column(ForeignKey("bank_papers.id"))
    number: Mapped[int] = mapped_column(Integer)  # printed number
    qid: Mapped[str] = mapped_column(String(100), unique=True, index=True)  # "neet-2018-q042", Hindi "neet-2018-hi-q042"
    subject: Mapped[str] = mapped_column(String(20), index=True)  # Physics | Chemistry | Biology; "" = unknown
    # Physics | Chemistry | Botany | Zoology (Biology split by chapter); Biology = chapter not in the split
    section: Mapped[str] = mapped_column(String(20))
    chapter: Mapped[str] = mapped_column(String(200), default="")  # "" = not tagged
    topic: Mapped[str] = mapped_column(String(200), default="")
    question_format: Mapped[str] = mapped_column(String(32), default="")  # single_correct | assertion_reason | ...
    difficulty: Mapped[str | None] = mapped_column(String(10), nullable=True)  # easy | medium | hard
    out_of_syllabus: Mapped[bool] = mapped_column(Boolean, default=False)
    question_text: Mapped[str] = mapped_column(Text)
    options: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])
    answer: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])  # accepted letters; [] = unknown
    bonus: Mapped[bool] = mapped_column(Boolean, default=False)
    has_figure: Mapped[bool] = mapped_column(Boolean, default=False)
    image_path: Mapped[str] = mapped_column(String(255))  # relative to artifact_dir, forward slashes
    page: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1-based page in the source PDF
    bbox: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)  # [x0, y0, x1, y1], fractions of the page
    figure_paths: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])
    figure_slots: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])  # "stem" or option letter, per figure
    answer_type: Mapped[str] = mapped_column(String(8), default="single")  # single | multiple (the printed label)
    solution: Mapped[str] = mapped_column(Text, default="")  # worked solution by Claude, ending "Answer: (B)"
    # Claude's one line when the printed answer looks wrong, there is none, or the question is ambiguous
    solution_note: Mapped[str] = mapped_column(Text, default="")
    needs_review: Mapped[str] = mapped_column(Text, default="", server_default="")
    ai_generated: Mapped[list[str]] = mapped_column(JSON, default=lambda: [])  # columns Claude produced; [] = untagged
    ai_model: Mapped[str | None] = mapped_column(String(80), nullable=True)  # model behind ai_generated
    source_text: Mapped[str] = mapped_column(Text, default="")  # text-layer stem + options, for audit
    content_hash: Mapped[str] = mapped_column(String(64), index=True)
    duplicate_of: Mapped[int | None] = mapped_column(ForeignKey("bank_questions.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    paper: Mapped[BankPaper] = relationship()


# --------------------------------------------------------------------------- #
# Idempotent SQLite migration for databases created by older builds
# --------------------------------------------------------------------------- #
# (table, column, SQLite column DDL). Every column is nullable; NULL = documented default.
MIGRATION_COLUMNS: tuple[tuple[str, str, str], ...] = (
    ("batches", "branch_id", "INTEGER REFERENCES branches(id)"),
    ("batches", "faculty_id", "INTEGER REFERENCES staff(id)"),
    ("intervention_records", "due_date", "VARCHAR(10)"),
    ("intervention_records", "status", "VARCHAR(32)"),
    ("intervention_records", "decision_note", "TEXT"),
    ("intervention_records", "retest_test_id", "INTEGER"),
    ("batches", "exam", "VARCHAR(50)"),
    ("batches", "exam_date", "VARCHAR(10)"),
    ("rubrics", "rubric_hash", "VARCHAR(64)"),
    ("rubrics", "status", "VARCHAR(32)"),
    ("rubrics", "parent_id", "INTEGER"),
    ("rubrics", "change_note", "TEXT"),
    ("rubrics", "source", "VARCHAR(16)"),
    ("student_submissions", "file_hash", "VARCHAR(64)"),
    ("student_submissions", "file_size", "INTEGER"),
    ("student_submissions", "page_count", "INTEGER"),
    ("student_submissions", "language_hints", "JSON"),
    ("student_submissions", "student_ref", "VARCHAR(160)"),
    ("student_submissions", "intake_batch_id", "VARCHAR(64)"),
    ("student_submissions", "attempts", "INTEGER"),
    ("student_submissions", "last_error_code", "VARCHAR(64)"),
    ("student_submissions", "flagged_pages", "JSON"),
    ("student_submissions", "page_confidences", "JSON"),
    ("student_submissions", "ocr_cache_hit", "BOOLEAN"),
    ("student_submissions", "custody_verified", "BOOLEAN"),
    ("student_submissions", "started_at", "DATETIME"),
    ("student_submissions", "completed_at", "DATETIME"),
    ("evaluation_results", "summary", "TEXT"),
    ("evaluation_results", "teaching_nudges", "JSON"),
    ("evaluation_results", "confusions", "JSON"),
    ("evaluation_results", "rubric_id", "INTEGER"),
    ("evaluation_results", "rubric_hash", "VARCHAR(64)"),
    ("evaluation_results", "version", "INTEGER"),
    ("evaluation_results", "release_status", "VARCHAR(32)"),
    ("evaluation_results", "reviewed_by", "VARCHAR(120)"),
    ("evaluation_results", "reviewed_at", "DATETIME"),
    ("evaluation_results", "review_note", "TEXT"),
    ("evaluation_results", "llm_cost_inr", "FLOAT"),
    ("evaluation_results", "cost_breakdown", "JSON"),
    # --- contract v3 ---
    ("batches", "faculty_lead", "VARCHAR(120)"),
    ("student_submissions", "input_kind", "VARCHAR(16)"),
    ("student_submissions", "audio_seconds", "FLOAT"),
    ("student_submissions", "voice_question", "INTEGER"),
    ("student_submissions", "detected_languages", "JSON"),
    # --- review reasons ---
    ("student_submissions", "review_reason", "VARCHAR(32)"),
    # --- question bank ids, sections and page regions ---
    ("bank_questions", "qid", "VARCHAR(100)"),
    ("bank_questions", "section", "VARCHAR(20)"),
    ("bank_questions", "page", "INTEGER"),
    ("bank_questions", "bbox", "JSON"),
    # --- question bank solutions and provenance ---
    ("bank_questions", "figure_slots", "JSON"),
    ("bank_questions", "answer_type", "VARCHAR(8)"),
    ("bank_questions", "solution", "TEXT"),
    ("bank_questions", "solution_note", "TEXT"),
    ("bank_questions", "needs_review", "TEXT DEFAULT ''"),
    ("bank_questions", "ai_generated", "JSON"),
    ("bank_questions", "ai_model", "VARCHAR(80)"),
)
# (index name, table, columns) - names match SQLAlchemy's ix_<table>_<column> for index=True;
# several columns are comma-separated. Indexes named in UNIQUE_INDEXES are created UNIQUE; an index
# whose stored columns differ is dropped and created again.
MIGRATION_INDEXES: tuple[tuple[str, str, str], ...] = (
    ("ix_batches_branch_id", "batches", "branch_id"),
    ("ix_batches_faculty_id", "batches", "faculty_id"),
    ("ix_student_submissions_file_hash", "student_submissions", "file_hash"),
    ("ix_student_submissions_student_ref", "student_submissions", "student_ref"),
    ("ix_student_submissions_intake_batch_id", "student_submissions", "intake_batch_id"),
    ("ix_bank_questions_qid", "bank_questions", "qid"),
    ("ix_bank_questions_pool", "bank_questions", ",".join(POOL_INDEX_COLUMNS)),
)
UNIQUE_INDEXES = frozenset({"ix_bank_questions_qid"})


def _ensure_columns(engine: Engine) -> list[str]:
    """Add missing nullable columns + indexes (SQLite only). Returns the 'table.column' names added."""
    if engine.dialect.name != "sqlite":
        return []
    added: list[str] = []
    with engine.begin() as conn:
        existing: dict[str, set[str]] = {}
        for table, column, ddl in MIGRATION_COLUMNS:
            if table not in existing:
                existing[table] = {row[1] for row in conn.execute(text(f'PRAGMA table_info("{table}")'))}
            if not existing[table]:
                continue  # table missing entirely (create_all failed?) - nothing to alter
            if column not in existing[table]:
                conn.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{column}" {ddl}'))
                existing[table].add(column)
                added.append(f"{table}.{column}")
        for name, table, columns in MIGRATION_INDEXES:
            table_columns = existing.get(table)
            if table_columns is None:
                table_columns = {row[1] for row in conn.execute(text(f'PRAGMA table_info("{table}")'))}
            if not set(columns.split(",")) <= table_columns:
                continue
            stored = [row[2] for row in conn.execute(text(f'PRAGMA index_info("{name}")'))]
            if stored and stored != columns.split(","):
                conn.execute(text(f'DROP INDEX "{name}"'))
            unique = "UNIQUE " if name in UNIQUE_INDEXES else ""
            quoted = ", ".join(f'"{column}"' for column in columns.split(","))
            conn.execute(text(f'CREATE {unique}INDEX IF NOT EXISTS "{name}" ON "{table}" ({quoted})'))
    if added:
        logger.info("Database migrated: added %d column(s): %s", len(added), ", ".join(added))
    return added


def _allow_direct_assignments(engine: Engine) -> bool:
    """Rebuild only the old SQLite assignment table with a NOT NULL batch, keeping ids and FKs."""
    if engine.dialect.name != "sqlite":
        return False
    with engine.connect() as conn:
        info = list(conn.execute(text('PRAGMA table_info("test_assignments")')))
    if not any(row[1] == "batch_id" and row[3] for row in info):
        return False
    ddl = str(CreateTable(TestAssignment.__table__).compile(dialect=engine.dialect))
    rebuild_ddl = ddl.replace("CREATE TABLE test_assignments (", "CREATE TABLE test_assignments_rebuild (", 1)
    assert rebuild_ddl != ddl
    model_columns = set(TestAssignment.__table__.columns.keys())
    columns = ", ".join(f'"{row[1]}"' for row in info if row[1] in model_columns)
    raw = engine.raw_connection()
    con = raw.driver_connection
    try:
        con.commit()
        con.execute("PRAGMA foreign_keys=OFF")
        count = con.execute("SELECT count(*) FROM test_assignments").fetchone()[0]
        con.executescript(f"""
            BEGIN IMMEDIATE;
            DROP TABLE IF EXISTS test_assignments_rebuild;
            {rebuild_ddl};
            INSERT INTO test_assignments_rebuild ({columns}) SELECT {columns} FROM test_assignments;
            DROP TABLE test_assignments;
            ALTER TABLE test_assignments_rebuild RENAME TO test_assignments;
            CREATE INDEX IF NOT EXISTS ix_test_assignments_test_id ON test_assignments (test_id);
        """)
        if con.execute("SELECT count(*) FROM test_assignments").fetchone()[0] != count:
            raise RuntimeError("Assignment migration changed the row count")
        con.commit()
        con.execute("PRAGMA foreign_keys=ON")
    except Exception:
        con.rollback()
        raw.invalidate()
        raise
    finally:
        raw.close()
    logger.info("Database migrated: test_assignments.batch_id is now nullable (direct assignments)")
    return True


# --------------------------------------------------------------------------- #
# Engine / session management
# --------------------------------------------------------------------------- #
_lock = threading.Lock()
_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None
_engine_url: str | None = None


def _build_engine(url: str) -> Engine:
    if not url.startswith("sqlite"):
        return create_engine(url, pool_pre_ping=True)

    # Background pipeline threads and request threads share the DB: allow cross-thread use
    # and wait (instead of failing) when another thread holds the write lock.
    engine = create_engine(url, connect_args={"check_same_thread": False, "timeout": 30})

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection: Any, _record: Any) -> None:
        from hashing import student_ref_for

        dbapi_connection.create_function("student_ref_for", 2, student_ref_for, deterministic=True)
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")  # readers (3 s UI polling) never block the worker
        cursor.close()

    return engine


def get_engine() -> Engine:
    """Engine for the current DATABASE_URL (rebuilt if the URL changed, e.g. between tests)."""
    global _engine, _session_factory, _engine_url
    url = get_settings().database_url
    if _engine is None or url != _engine_url:
        with _lock:
            if _engine is None or url != _engine_url:
                old = _engine
                _engine = _build_engine(url)
                _session_factory = sessionmaker(bind=_engine, expire_on_commit=False)
                _engine_url = url
                if old is not None:
                    old.dispose()
    return _engine


def SessionLocal() -> Session:  # noqa: N802 - conventional FastAPI name
    get_engine()
    assert _session_factory is not None
    return _session_factory()


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request."""
    with SessionLocal() as db:
        yield db


def _mark_test_keys(engine: Engine) -> None:
    """Rubrics that graded online attempts before Rubric.source existed are saved-test keys (bank answers).
    SQLite only, like _ensure_columns: another database starts with the column and every key marked."""
    if engine.dialect.name != "sqlite":
        return
    with engine.begin() as conn:
        conn.execute(text(
            "UPDATE rubrics SET source = 'saved_test' WHERE source IS NULL AND id IN ("
            "SELECT s.rubric_id FROM student_submissions s JOIN test_attempts a ON a.submission_id = s.id)"
        ))


def init_db() -> None:
    engine = get_engine()
    Base.metadata.create_all(engine)
    _ensure_columns(engine)
    _allow_direct_assignments(engine)
    _mark_test_keys(engine)
    _backfill_submission_attempts(engine)
    _backfill_low_confidence_answers(engine)
    _consolidate_pending_actions(engine)


def _consolidate_pending_actions(engine: Engine) -> None:
    """Consolidate legacy report-specific pending rows and preserve their linked tests."""
    from hashing import pending_action_key
    from sqlalchemy import select, update

    with Session(engine) as db:
        groups: dict[str, list[PlanAction]] = {}
        for row in db.scalars(select(PlanAction).where(PlanAction.status == "pending").order_by(PlanAction.id)):
            key = pending_action_key(row.student_key, row.kind, row.chapter, row.subject, row.title)
            groups.setdefault(key, []).append(row)
        changed = {key: rows for key, rows in groups.items() if len(rows) > 1 or rows[0].pending_key != key}
        if not changed:
            return
        for rows in changed.values():
            for row in rows:
                row.pending_key = None
        db.flush()
        for key, rows in changed.items():
            survivor = rows[0]
            newest = sorted(rows, key=lambda row: (row.created_at, row.id), reverse=True)
            submissions = [sub for row in rows if row.submission_id is not None
                           and (sub := db.get(StudentSubmission, row.submission_id)) is not None]
            if submissions:
                survivor.submission_id = max(submissions, key=lambda sub: (sub.created_at, sub.id)).id
            for field in ("due_date", "reason", "priority", "estimate_min"):
                setattr(survivor, field, next((getattr(row, field) for row in newest
                                              if getattr(row, field) is not None), None))
            duplicates = rows[1:]
            if duplicates:
                db.execute(update(PracticeTest).where(PracticeTest.action_id.in_([row.id for row in duplicates]))
                           .values(action_id=survivor.id))
                for row in duplicates:
                    db.delete(row)
            survivor.pending_key = key
        db.commit()


def _backfill_low_confidence_answers(engine: Engine) -> None:
    """Count hard-to-read answers on sheets graded before the low_confidence_answers column existed.

    The column was added with DEFAULT 0, so an older graded sheet reads as having none. A sheet with
    0, a stored result and no review yet gets the count from its graded answers: answered, read below
    the OCR confidence threshold. Typed and online answers are read at confidence 1.0, so they never
    count. Reviewed sheets are skipped (the review recorded its own count). Idempotent."""
    from sqlalchemy import select

    threshold = get_settings().ocr_confidence_threshold
    with Session(engine) as db:
        reviewed = select(OcrReview.submission_id)
        online = select(TestAttempt.submission_id).where(TestAttempt.submission_id.is_not(None))
        rows = db.scalars(
            select(StudentSubmission).where(
                StudentSubmission.status.in_((SubmissionStatus.COMPLETED, SubmissionStatus.HUMAN_REVIEW_REQUIRED)),
                (StudentSubmission.low_confidence_answers.is_(None)) | (StudentSubmission.low_confidence_answers == 0),
                StudentSubmission.is_demo.is_(False),
                StudentSubmission.id.not_in(reviewed),
                StudentSubmission.id.not_in(online),
            )
        )
        changed = False
        for sub in rows:
            if (sub.input_kind or INPUT_DOCUMENT) == INPUT_VOICE or sub.result is None:
                continue
            count = 0
            for q in sub.result.question_evaluations or []:
                if not isinstance(q, dict) or not str(q.get("student_answer") or "").strip():
                    continue
                if q.get("result_kind") in ("blank", "bonus") or q.get("corrected_by_faculty"):
                    continue
                try:
                    confidence = float(q.get("confidence") if q.get("confidence") is not None else 1)
                except (TypeError, ValueError):
                    continue
                count += confidence < threshold
            if count:
                sub.low_confidence_answers = count
                changed = True
        if changed:
            db.commit()


def _backfill_submission_attempts(engine: Engine) -> None:
    """Link older attempt submissions to their saved test without overwriting linked rows."""
    if engine.dialect.name != "sqlite":
        return
    required = {
        "student_submissions": {"id", "test_id", "assignment_id", "origin"},
        "test_attempts": {"id", "test_id", "submission_id", "assignment_id"},
        "practice_tests": {"id", "origin"},
    }
    with engine.begin() as conn:
        for table, columns in required.items():
            existing = {row[1] for row in conn.execute(text(f'PRAGMA table_info("{table}")'))}
            if not columns <= existing:
                return
        conn.execute(text("""
            WITH linked AS (
                SELECT a.submission_id, a.test_id, a.assignment_id, t.origin AS test_origin
                FROM test_attempts a JOIN practice_tests t ON t.id = a.test_id
                WHERE a.id = (SELECT MIN(first.id) FROM test_attempts first
                              WHERE first.submission_id = a.submission_id)
            )
            UPDATE student_submissions
            SET test_id = (SELECT test_id FROM linked WHERE submission_id = student_submissions.id),
                assignment_id = (SELECT assignment_id FROM linked WHERE submission_id = student_submissions.id),
                origin = CASE
                    WHEN (SELECT assignment_id FROM linked WHERE submission_id = student_submissions.id)
                         IS NOT NULL THEN 'assignment'
                    WHEN (SELECT test_origin FROM linked WHERE submission_id = student_submissions.id)
                         = 'student' THEN 'student'
                    ELSE origin END
            WHERE test_id IS NULL AND id IN (SELECT submission_id FROM linked)
        """))


def dispose_engine() -> None:
    """Close every pooled connection (tests call this so temp DB files can be removed)."""
    global _engine, _session_factory, _engine_url
    with _lock:
        if _engine is not None:
            _engine.dispose()
        _engine = _session_factory = _engine_url = None


class PlanAction(Base):
    """A recommended action from a report that the student does now (done) or keeps for a date (pending)."""

    __tablename__ = "plan_actions"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_key: Mapped[str] = mapped_column(String(160), index=True)  # hashing.student_key
    submission_id: Mapped[int | None] = mapped_column(ForeignKey("student_submissions.id"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    chapter: Mapped[str | None] = mapped_column(String(200), nullable=True)
    subject: Mapped[str | None] = mapped_column(String(200), nullable=True)  # the section of a practice test
    kind: Mapped[str] = mapped_column(String(16))  # practice | review | reassess
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)  # pending | done
    due_date: Mapped[str | None] = mapped_column(String(10), nullable=True)  # ISO date
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    pending_key: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True, index=True)
    reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    priority: Mapped[str | None] = mapped_column(String(8), nullable=True)
    estimate_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completion_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    evidence_submission_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    evidence_attempt_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    @staticmethod
    def pending_identity(student_key: str, submission_id: int | None, kind: str,
                         chapter: str | None, subject: str | None, title: str) -> str:
        """A NULL-safe identity for a pending recommendation."""
        import hashlib
        import json

        identity = [student_key, submission_id, kind, chapter, subject, title]
        return hashlib.sha256(json.dumps(identity, ensure_ascii=True).encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- #
# Saved tests (practice_tests.py, routers/test_routes.py)
# --------------------------------------------------------------------------- #
class PracticeTest(Base):
    """A saved question-bank test: the drawn questions (qids, in test order) and how they were drawn."""

    __tablename__ = "practice_tests"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(16))  # mock (an exam pattern) | practice (a blueprint)
    pattern: Mapped[str | None] = mapped_column(String(32), nullable=True)  # question_bank.PATTERNS key; None = practice
    blueprint: Mapped[dict[str, int]] = mapped_column(JSON)  # {section: count}, the counts drawn
    # chapters, difficulties, years, include_out_of_syllabus, include_flagged
    filters: Mapped[dict[str, Any]] = mapped_column(JSON, default=lambda: {})
    seed: Mapped[int] = mapped_column(Integer)
    qids: Mapped[list[str]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    # staff (the institute's Tests page) | student (a student's own practice test); NULL = staff
    origin: Mapped[str | None] = mapped_column(String(16), nullable=True)
    student_key: Mapped[str | None] = mapped_column(String(160), nullable=True)  # hashing.student_key of its maker
    objective: Mapped[str | None] = mapped_column(String(24), nullable=True)
    status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    delivery_format: Mapped[str | None] = mapped_column(String(16), nullable=True)
    content_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    content_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    prior_submission_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class TestAssignment(Base):
    """A saved test set for a batch (batch_id) or for named students (batch_id NULL, see
    TestAssignmentRecipient), with the date it is due."""

    __tablename__ = "test_assignments"
    __table_args__ = (UniqueConstraint("test_id", "batch_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    test_id: Mapped[int] = mapped_column(ForeignKey("practice_tests.id"), index=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id"), nullable=True)
    due_date: Mapped[str] = mapped_column(String(10))  # ISO date
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    delivery_mode: Mapped[str | None] = mapped_column(String(16), nullable=True)
    max_attempts: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result_visibility: Mapped[str | None] = mapped_column(String(16), nullable=True)


class TestAssignmentRecipient(Base):
    """A student named on a direct assignment, by the email they sign in with (stripped, lowercased).
    There is no account table: an email nobody has signed in with yet waits until someone does."""

    __tablename__ = "test_assignment_recipients"
    __table_args__ = (UniqueConstraint("assignment_id", "email"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("test_assignments.id"))
    email: Mapped[str] = mapped_column(String(160), index=True)
    student_key: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class TestAttempt(Base):
    """One online attempt at a saved test, scored +4 / -1 / 0, and the sheet that carries it into the reports."""

    __tablename__ = "test_attempts"
    __table_args__ = (Index("ix_test_attempts_token", "test_id", "attempt_token", unique=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    test_id: Mapped[int] = mapped_column(ForeignKey("practice_tests.id"), index=True)
    assignment_id: Mapped[int | None] = mapped_column(ForeignKey("test_assignments.id"), nullable=True)
    student_name: Mapped[str] = mapped_column(String(120))
    roll_no: Mapped[str | None] = mapped_column(String(40), nullable=True)
    answers: Mapped[dict[str, list[str]]] = mapped_column(JSON)  # qid -> letters ([] or absent = blank)
    score: Mapped[int] = mapped_column(Integer)
    max_score: Mapped[int] = mapped_column(Integer)
    correct: Mapped[int] = mapped_column(Integer)
    wrong: Mapped[int] = mapped_column(Integer)
    blank: Mapped[int] = mapped_column(Integer)
    per_section: Mapped[dict[str, dict[str, int]]] = mapped_column(JSON)  # {section: {correct, wrong, blank, score}}
    submission_id: Mapped[int | None] = mapped_column(ForeignKey("student_submissions.id"), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    attempt_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    session_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class TestAttemptSession(Base):
    __tablename__ = "test_attempt_sessions"
    __table_args__ = (Index("ix_attempt_sessions_token", "test_id", "attempt_token", unique=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    test_id: Mapped[int] = mapped_column(ForeignKey("practice_tests.id"), index=True)
    assignment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    student_key: Mapped[str] = mapped_column(String(160), index=True)
    student_name: Mapped[str] = mapped_column(String(120))
    roll_no: Mapped[str | None] = mapped_column(String(40), nullable=True)
    attempt_token: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="in_progress")
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    deadline_at: Mapped[datetime] = mapped_column(UTCDateTime)
    answers: Mapped[dict[str, list[str]]] = mapped_column(JSON, default=dict)
    saved_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    attempt_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class BatchStudent(Base):
    """A student on a batch's roster (PUT /api/batches/{id}/students), so a new batch knows its students
    before any sheet arrives. A batch without roster rows keeps counting the students of its sheets."""

    __tablename__ = "batch_students"
    # Emails are stored lowercased, and SQLite treats NULLs as distinct: unique per batch only when present.
    __table_args__ = (UniqueConstraint("batch_id", "email", name="uq_batch_students_email"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("batches.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    roll_no: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)

    @validates("email")
    def _email(self, _key: str, value: str | None) -> str | None:
        return value.strip().lower() if value else None


MIGRATION_COLUMNS += (
    ("test_assignment_recipients", "student_key", "VARCHAR(160)"),
    ("plan_actions", "pending_key", "VARCHAR(64)"),
    ("test_attempts", "attempt_token", "VARCHAR(64)"),
    ("practice_tests", "origin", "VARCHAR(16)"),
    ("practice_tests", "student_key", "VARCHAR(160)"),
    ("student_submissions", "origin", "VARCHAR(16)"),
    ("student_submissions", "shared_with_institute", "BOOLEAN DEFAULT 0"),
    ("student_submissions", "test_id", "INTEGER"),
    ("student_submissions", "assignment_id", "INTEGER"),
    ("student_submissions", "self_reported_started_at", "DATETIME"),
    ("student_submissions", "self_reported_finished_at", "DATETIME"),
    ("student_submissions", "test_conditions", "VARCHAR(300)"),
    ("student_submissions", "low_confidence_answers", "INTEGER DEFAULT 0"),
    ("practice_tests", "objective", "VARCHAR(24)"),
    ("practice_tests", "status", "VARCHAR(16)"),
    ("practice_tests", "approved_by", "VARCHAR(120)"),
    ("practice_tests", "approved_at", "DATETIME"),
    ("practice_tests", "delivery_format", "VARCHAR(16)"),
    ("practice_tests", "content_snapshot", "JSON"),
    ("practice_tests", "content_hash", "VARCHAR(64)"),
    ("practice_tests", "action_id", "INTEGER"),
    ("practice_tests", "prior_submission_id", "INTEGER"),
    ("test_assignments", "delivery_mode", "VARCHAR(16)"),
    ("test_assignments", "max_attempts", "INTEGER"),
    ("test_assignments", "duration_min", "INTEGER"),
    ("test_assignments", "result_visibility", "VARCHAR(16)"),
    ("test_attempts", "session_id", "INTEGER"),
    ("plan_actions", "reason", "VARCHAR(300)"),
    ("plan_actions", "priority", "VARCHAR(8)"),
    ("plan_actions", "estimate_min", "INTEGER"),
    ("plan_actions", "completion_type", "VARCHAR(16)"),
    ("plan_actions", "evidence_submission_id", "INTEGER"),
    ("plan_actions", "evidence_attempt_id", "INTEGER"),
)
MIGRATION_INDEXES += (
    ("ix_plan_actions_pending_key", "plan_actions", "pending_key"),
    ("ix_test_attempts_token", "test_attempts", "test_id,attempt_token"),
    ("ix_student_submissions_test_id", "student_submissions", "test_id"),
    ("ix_test_attempt_sessions_test_id", "test_attempt_sessions", "test_id"),
    ("ix_test_attempt_sessions_student_key", "test_attempt_sessions", "student_key"),
    ("ix_attempt_sessions_token", "test_attempt_sessions", "test_id,attempt_token"),
)
UNIQUE_INDEXES |= frozenset({"ix_plan_actions_pending_key", "ix_test_attempts_token"})
UNIQUE_INDEXES |= frozenset({"ix_attempt_sessions_token"})
