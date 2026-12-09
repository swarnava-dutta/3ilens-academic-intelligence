"""Saved question-bank tests, batch assignments, and online attempts.

A saved test stores the drawn qids, seed and filters with a snapshot of the paper's content and key;
questions() restores that content in test order for every later read, PDF and grading run.

An online attempt is scored here as the mock-test page scores it: +4 correct, -1 wrong, 0 blank; a
question with accepted alternatives is correct when exactly one keyed option is chosen. record_attempt()
then files the attempt as a StudentSubmission, so it shows in the report, Students and Cohort like an
uploaded sheet:
  - the sheet is a typed answer list ("12. B" lines) stored through uploads.store_upload (custody
    hash, page count), and the transcript is that same list read by typed_sheets.read_mcq;
  - the answer key is an all-MCQ +4 / -1 rubric built from the bank rows (chapter as topic, so the
    report is per chapter), one rubric row identified by the test id and content hash, so every
    attempt at a test is one sitting in Cohort;
  - the pipeline grades the stored transcript in evaluation-only mode: no pre-processing, no OCR,
    no review gate (the answers are exact) and no grading call (an all-MCQ rubric).
Accepted alternatives are stored as accepted_options; bonus questions award full marks to everyone.
"""
from __future__ import annotations

import io
import json
import math
import threading
from copy import deepcopy
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from typing import Any

import pymupdf
from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

import cohort
import pipeline
import results_store
import rubric_store
import typed_sheets
import uploads
from config import get_settings
from database import (
    BankQuestion,
    BankPaper,
    PracticeTest,
    Rubric,
    StudentSubmission,
    SubmissionStatus,
    TestAssignment,
    TestAttempt,
    TestAttemptSession,
    append_log,
)
from errors import ApiError
from hashing import rubric_hash, student_ref_for

MOCK_MINUTES = {"neet": 180, "neet-200": 200, "aipmt-mains": 120}  # the real exams, as on the mock-test page
PRACTICE_SECONDS_PER_QUESTION = 90
MARKS = {"correct": 4, "wrong": -1, "blank": 0}
LETTERS = "ABCD"
RUN_REASON = "online_test"  # run.json reason of the evaluation-only run
LINES_PER_PAGE = 50  # typed answer list
POLICY = {"partial_credit": "all_or_nothing", "negative_marks": 1, "scheme_name": "+4 / -1"}
# Held from the look-up to the commit of a test's rubric, so attempts that arrive together (a batch
# finishing a test) never create two. ponytail: per process; a second server process could still
# race. Upgrade path: a unique rubric_hash or a rubric id on the test.
_RUBRIC_LOCK = threading.Lock()


def duration_min(test: PracticeTest) -> int:
    """The real exam's length for a mock; 90 seconds a question for a practice test."""
    total = len(test.qids)
    if test.kind == "mock":
        return MOCK_MINUTES.get(test.pattern or "", total)
    return math.ceil(total * PRACTICE_SECONDS_PER_QUESTION / 60)


def questions(db: Session, test: PracticeTest) -> list[BankQuestion]:
    """Questions in test order, using the stored paper's content when available."""
    rows = db.scalars(
        select(BankQuestion).options(joinedload(BankQuestion.paper)).where(BankQuestion.qid.in_(test.qids))
    ).all()
    by_qid = {q.qid: q for q in rows}
    if test.content_snapshot:
        snapshot = test.content_snapshot
        items = snapshot.get("questions", []) if isinstance(snapshot, dict) else snapshot
        saved = {q["qid"]: q for q in items}
        out = []
        for number, qid in enumerate(test.qids, start=1):
            item = saved.get(qid)
            bank = by_qid.get(qid)
            if item is None:
                if bank is not None:
                    out.append(bank)
                continue
            values = {column.name: deepcopy(getattr(bank, column.name))
                      for column in BankQuestion.__table__.columns} if bank is not None else {
                "number": number, "subject": item["section"], "question_format": "single_correct",
                "image_path": "", "figure_paths": [], "solution": "", "solution_note": "",
                "ai_generated": [], "answer_type": "single",
            }
            values.update({key: deepcopy(value) for key, value in item.items()
                           if key in BankQuestion.__table__.columns})
            question = BankQuestion(**values)
            source = item.get("source")
            question.paper = BankPaper(slug=source["paper"], title=source["title"], year=source["year"]) if source else (
                bank.paper if bank is not None else BankPaper(slug="saved", title=test.title, year=0)
            )
            out.append(question)
        return out
    return [by_qid[qid] for qid in test.qids if qid in by_qid]


def content_snapshot(rows: list[BankQuestion]) -> dict[str, Any]:
    """The content and key used to print and grade this paper."""
    fields = ("qid", "section", "subject", "chapter", "topic", "difficulty", "question_text", "answer", "bonus",
              "answer_type", "figure_slots", "question_format", "image_path", "figure_paths", "number",
              "solution", "solution_note", "ai_generated", "ai_model")
    return {"questions": [{**{key: deepcopy(getattr(q, key)) for key in fields},
                           "options": question_options(q),
                           "source": {"paper": q.paper.slug, "title": q.paper.title, "year": q.paper.year}}
                          for q in rows]}


def now() -> datetime:
    return datetime.now(timezone.utc)


def expire_sessions(db: Session, sessions: list[TestAttemptSession]) -> None:
    changed = False
    for session in sessions:
        if session.status == "in_progress" and now() > session.deadline_at + timedelta(seconds=120):
            session.status = "expired"
            changed = True
    if changed:
        db.commit()


def attempts_used(db: Session, assignment_id: int, student_key: str) -> int:
    sessions = list(db.scalars(select(TestAttemptSession).where(
        TestAttemptSession.assignment_id == assignment_id, TestAttemptSession.student_key == student_key)))
    expire_sessions(db, sessions)
    older = db.scalars(select(TestAttempt).where(TestAttempt.assignment_id == assignment_id,
                                                TestAttempt.session_id.is_(None))).all()
    return sum(s.status in ("submitted", "expired") for s in sessions) + sum(
        student_ref_for(a.student_name, a.roll_no) == student_key for a in older)


def clean_answers(rows: list[BankQuestion], answers: Mapping[str, list[str]]) -> dict[str, list[str]]:
    """qid -> sorted distinct upper-case letters, blanks dropped. 422 invalid_request for a qid not
    in the test, a letter that is not an option, or two letters on a single-answer question."""
    by_qid = {q.qid: q for q in rows}
    out: dict[str, list[str]] = {}
    for qid, raw in answers.items():
        q = by_qid.get(qid)
        if q is None:
            raise ApiError(422, f"Invalid attempt - {qid} is not a question of this test.", "invalid_request")
        letters = sorted({letter.strip().upper() for letter in raw})
        if any(len(letter) != 1 or letter not in LETTERS for letter in letters):
            raise ApiError(422, f"Invalid attempt - {qid}: answers are option letters A-D.",
                           "invalid_request")
        if len(letters) > 1 and q.answer_type != "multiple" and len(q.answer) <= 1 and not q.bonus:
            raise ApiError(422, f"Invalid attempt - {qid} takes one option.", "invalid_request")
        if letters:
            out[qid] = letters
    return out


def grade(q: BankQuestion, chosen: list[str]) -> str:
    """correct | wrong | blank, as the mock-test page grades."""
    if q.bonus:
        return "correct"
    if not chosen:
        return "blank"
    return "correct" if len(chosen) == 1 and chosen[0] in q.answer else "wrong"


def score(rows: list[BankQuestion], answers: Mapping[str, list[str]]) -> dict[str, Any]:
    """{score, max_score, correct, wrong, blank, per_section: {section: {correct, wrong, blank, score}}}."""
    total = dict.fromkeys(MARKS, 0)
    sections: dict[str, dict[str, int]] = {}
    for q in rows:
        outcome = grade(q, answers.get(q.qid, []))
        section = sections.setdefault(q.section, {**dict.fromkeys(MARKS, 0), "score": 0})
        for tally in (total, section):
            tally[outcome] += 1
        section["score"] += MARKS[outcome]
    return {
        "score": sum(MARKS[k] * n for k, n in total.items()), "max_score": MARKS["correct"] * len(rows),
        **total, "per_section": sections,
    }


# --------------------------------------------------------------------------- #
# Into the reports: rubric, typed answer list, transcript, queued sheet
# --------------------------------------------------------------------------- #
def _option(q: BankQuestion, letter: str, text: str) -> str:
    """An option's text for the rubric, which needs one: a figure option (or an empty one) is named."""
    what = "figure" if letter in (q.figure_slots or []) else "not transcribed"
    return " ".join(text.split())[:500] or f"(option {letter} - {what})"


def question_options(q: BankQuestion) -> list[str]:
    """Four option slots, retaining labels when text was not transcribed."""
    return [q.options[i] if i < len(q.options) else "" for i in range(len(LETTERS))]


def _rubric(db: Session, test: PracticeTest, rows: list[BankQuestion]) -> Rubric:
    """The test's answer key as an all-MCQ +4 / -1 rubric: the same row for every attempt (committed)."""
    items = []
    for number, q in enumerate(rows, start=1):
        item: dict[str, Any] = {
            "question": number, "topic": q.chapter or q.section, "chapter": q.chapter or None,
            "subject": q.subject or q.section, "max_marks": MARKS["correct"], "effort_hours": 1,
            "question_type": "mcq", "prompt": q.question_text[:5000] or None,
            "options": [_option(q, letter, text) for letter, text in zip(LETTERS, question_options(q))],
        }
        if q.bonus:
            item["bonus"] = True
        elif len(q.answer) > 1:
            item["accepted_options"] = sorted(q.answer)
        else:
            item["correct_option"] = q.answer[0]
        items.append(item)
    subjects = {item["subject"] for item in items}
    suffix = f" (test {test.id})"
    content = rubric_store.validate_content(
        {"name": test.title[:200 - len(suffix)] + suffix,
         "subject": None if len(subjects) == 1 else "NEET", "questions": items,
         "marking_policy": POLICY, "paper_code": str(test.id)},
        "test key",
    )
    digest = rubric_hash(content.model_dump(exclude_none=True))
    with _RUBRIC_LOCK:
        existing = db.scalar(
            select(Rubric).where(Rubric.name == content.name, Rubric.rubric_hash == digest).order_by(Rubric.id).limit(1)
        )
        if existing is not None:
            if existing.source != "saved_test":
                existing.source = "saved_test"
                db.commit()
            return existing
        rubric = rubric_store.create_rubric(db, content)
        rubric.source = "saved_test"  # the bank's answers: reports never call this key drafted
        db.commit()  # before the sheet: the key stays for the next attempt even if this one fails
        return rubric


def _entries(rows: list[BankQuestion], answers: Mapping[str, list[str]]) -> dict[int, list[str]]:
    """Question number -> letters as the rubric reads them ([] = blank)."""
    out = {}
    for number, q in enumerate(rows, start=1):
        chosen = answers.get(q.qid, [])
        out[number] = chosen
    return out


def _sheet_pdf(header: list[str], entries: dict[int, list[str]]) -> tuple[bytes, dict[int, int]]:
    """The typed answer list and the page of each entry."""
    lines = [*header, "", *(f"{n}. {', '.join(letters) or '-'}" for n, letters in entries.items())]
    pages = {n: (len(header) + 1 + i) // LINES_PER_PAGE + 1 for i, n in enumerate(entries)}
    with pymupdf.open() as doc:
        for start in range(0, len(lines), LINES_PER_PAGE):
            doc.new_page().insert_text((56, 56), "\n".join(lines[start:start + LINES_PER_PAGE]), fontsize=11)
        return doc.tobytes(), pages


def record_attempt(
    db: Session,
    test: PracticeTest,
    rows: list[BankQuestion],
    answers: dict[str, list[str]],
    *,
    student_name: str,
    roll_no: str | None,
    assignment: TestAssignment | None,
    started_at: datetime | None,
    attempt_token: str | None = None,
    session: TestAttemptSession | None = None,
    viewer_batch_id: int | None = None,
    origin: str | None = None,
    student_ref: str | None = None,
) -> tuple[TestAttempt, bool]:
    """Store an attempt, its sheet and transcript before committing; return (attempt, created).
    The caller queues pipeline.process_submission(attempt.submission_id, mode=evaluation_only)."""
    token_query = select(TestAttempt).where(TestAttempt.test_id == test.id, TestAttempt.attempt_token == attempt_token)
    if attempt_token is not None:
        existing = db.scalar(token_query)
        if existing is not None:
            return existing, False
    settings = get_settings()
    attempt = TestAttempt(
        test_id=test.id, assignment_id=assignment.id if assignment else None, student_name=student_name,
        roll_no=roll_no, answers=answers, started_at=started_at, attempt_token=attempt_token, **score(rows, answers),
        session_id=session.id if session is not None else None,
    )
    entries = _entries(rows, answers)
    header = [f"Online test: {test.title}", f"Student: {student_name}" + (f"   Roll no: {roll_no}" if roll_no else "")]
    data, entry_pages = _sheet_pdf(header, entries)
    name = uploads.display_filename(f"Online test {test.id} - {student_name}.pdf")
    path, mime, size, sha256 = uploads.store_upload(UploadFile(io.BytesIO(data), filename=name), name, settings)
    job_dir = None
    try:
        description, page_count = uploads.inspect_document(path, mime, settings)
        rubric = _rubric(db, test, rows)
        ref = student_ref or student_ref_for(student_name, roll_no)
        batch_id = (assignment.batch_id if assignment else None) or viewer_batch_id or db.scalar(
            select(StudentSubmission.batch_id).where(StudentSubmission.student_ref == ref)
            .order_by(StudentSubmission.id.desc()).limit(1)
        ) or cohort._context(db, None)[1].id
        sub = StudentSubmission(
            student_name=student_name, file_path=str(path.resolve()), original_filename=name, mime_type=mime,
            status=SubmissionStatus.PENDING, current_step="Queued", processing_log=[], is_demo=False,
            batch_id=batch_id, rubric_id=rubric.id, file_hash=sha256, file_size=size, page_count=page_count,
            language_hints=["en"], student_ref=ref, attempts=0,
            ocr_confidence=1.0, detected_languages=[],
            origin=origin, test_id=test.id, assignment_id=assignment.id if assignment else None,
        )
        answered = sum(1 for letters in entries.values() if letters)
        append_log(
            sub, "Ingestion",
            f"Online test '{test.title}' (test {test.id}): {answered} of {len(rows)} question(s) answered in the "
            f"test player, scored {attempt.score}/{attempt.max_score}. Stored as a typed answer list ({description}, "
            f"{uploads.human_size(size)}); SHA-256 {sha256[:12]}... recorded for chain of custody. The answers are "
            "the transcript stored from the submitted answers.",
        )
        pipeline.log_queued(sub, rubric)
        db.add(sub)
        db.flush()
        attempt.submission_id = sub.id
        db.add(attempt)
        db.flush()
        if session is not None:
            session.status = "submitted"
            session.attempt_id = attempt.id
            session.answers = deepcopy(answers)
        route = typed_sheets.Route(
            typed_sheets.PATH_MCQ, "online test answers", typed_sheets.PDF_MIME, pages=page_count or 1,
            entries=entries, entry_pages=entry_pages,
        )
        job_dir = results_store.job_dir(sub.id)
        job_dir.mkdir(parents=True, exist_ok=True)
        artifact = pipeline.transcript_artifact(typed_sheets.read_mcq(route), rubric)
        (job_dir / pipeline.OCR_FILE).write_text(json.dumps(artifact, indent=2), encoding="utf-8")
        db.commit()
    except BaseException as exc:
        db.rollback()
        uploads.discard(path)
        if job_dir is not None:
            try:
                (job_dir / pipeline.OCR_FILE).unlink(missing_ok=True)
                job_dir.rmdir()
            except OSError:
                pass
        if isinstance(exc, IntegrityError) and attempt_token is not None:
            existing = db.scalar(token_query)
            if existing is not None:
                return existing, False
        raise
    return attempt, True
