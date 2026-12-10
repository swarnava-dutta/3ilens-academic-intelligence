"""Saved tests (practice_tests.py):

- POST /api/tests                          MockTestInput fields + title, origin, student_key -> TestOut
                                           (a mock in an exam pattern, or a practice test from a
                                           blueprint), stored by id; origin "student" needs student_key
- GET  /api/tests[?origin=&student_key=]   -> list[TestSummary], newest first, with their assignments
                                           (origin=staff: the institute's list, without students' own)
- GET  /api/assignments[?batch_id=&student_key=]
                                           -> list[AssignedTest] by due date, each with the student's
                                           latest attempt through it when student_key is given
- GET  /api/tests/{id}[?include_key=true]  -> TestOut, with answer_key and solutions only on opt-in;
                                           for=student always leaves them out
- GET  /api/tests/{id}/paper.pdf           printable paper with its answer sheet (qp_pdf.paper_pdf)
- GET  /api/tests/{id}/key.pdf             answer key the upload flow reads with no AI (qp_pdf.key_pdf)
- POST /api/tests/{id}/assignments         batch or student emails, date and attempt policy -> AssignmentOut
- PATCH /api/tests/{id}/assignments/{id}   change the existing assignment's date or rules
- GET  /api/tests/{id}/assignments         -> list[AssignmentOut], by due date
- POST /api/tests/{id}/attempts            an online attempt -> AttemptOut: the score, the answer key
                                           and solutions, and the sheet it was filed as (graded in the
                                           background into the report, Students and Cohort)
- GET  /api/tests/{id}/attempts            -> list[AttemptRow], newest first

No AI call on any route. Errors: 404 unknown_test; 422 invalid_request (bad body, more questions than
one answer key holds), not_enough_questions, unknown_batch, unknown_assignment, invalid_student_name.
409 already_assigned, already_assigned_students.
"""
from __future__ import annotations

import re
import threading
from contextlib import nullcontext
from datetime import timedelta, timezone
from typing import Annotated, Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from sqlalchemy import false, func, or_, select
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql.elements import ColumnElement

import pipeline
import attempt_scope
import visibility
import practice_tests
import qp_pdf
import question_bank
import uploads
from database import BankQuestion, Batch, BatchStudent, EvaluationResult, PlanAction, PracticeTest, StudentSubmission, TestAssignment, TestAttempt, TestAttemptSession, get_db
from database import TestAssignmentRecipient as Recipient
from hashing import STUDENT_REF_MAX, sha256_json, student_key, student_ref_for
from internal_auth import StudentViewer, optional_student_viewer
from errors import ApiError
from routers import question_bank_routes
from schemas import (
    MAX_RUBRIC_QUESTIONS,
    AssignedAttempt,
    AssignedTest,
    AssignmentInput,
    AssignmentOut,
    AssignmentPatch,
    AttemptInput,
    AttemptOut,
    AttemptRow,
    AttemptStartInput,
    AttemptStartOut,
    AttemptSaveInput,
    AttemptSaveOut,
    SectionScore,
    TestInput,
    TestOriginLit,
    TestOut,
    TestSummary,
    TestApproveInput,
)

__all__ = [  # the models moved to schemas.py; kept importable from here
    "AssignedAttempt", "AssignedTest", "AssignmentInput", "AssignmentOut", "AttemptInput", "AttemptOut",
    "AttemptRow", "SectionScore", "TestInput", "TestOut", "TestSummary", "router",
]

router = APIRouter(tags=["Saved tests"], route_class=question_bank_routes._InvalidRequestRoute)
DbSession = Annotated[Session, Depends(get_db)]
PDF = {200: {"content": {"application/pdf": {}}}, 404: {"description": "No such test (unknown_test)"}}
StudentKeyQuery = Annotated[str | None, Query(min_length=1, max_length=STUDENT_REF_MAX)]
Viewer = Annotated[StudentViewer | None, Depends(optional_student_viewer)]
_SESSION_LOCK = threading.RLock()
IST = timezone(timedelta(hours=5, minutes=30))


def _test(db: Session, test_id: int) -> PracticeTest:
    test = db.get(PracticeTest, test_id)
    if test is None:
        raise ApiError(404, f"Test {test_id} not found.", "unknown_test")
    return test


def _head(test: PracticeTest, total: int) -> dict[str, Any]:
    return {
        "id": test.id, "title": test.title, "kind": test.kind, "pattern": test.pattern, "blueprint": test.blueprint,
        "seed": test.seed, "total": total, "created_at": test.created_at,
        "duration_min": practice_tests.duration_min(test),
        **_lifecycle(test),
    }


def _lifecycle(test: PracticeTest) -> dict[str, Any]:
    return {"objective": test.objective or ("full_mock" if test.kind == "mock" else "practice"),
            "status": test.status or "approved", "approved_by": test.approved_by,
            "approved_at": test.approved_at, "delivery_format": test.delivery_format,
            "content_version": test.content_hash[:12] if test.content_hash else None, "action_id": test.action_id}


def _key(rows: list[BankQuestion], include_solutions: bool = False) -> dict[str, Any]:
    """answer_key and solutions as POST /api/question-bank/tests sends them."""
    return {
        "answer_key": {q.qid: [] if q.bonus else q.answer for q in rows},
        "solutions": {
            q.qid: {"text": q.solution, "note": q.solution_note or "", "ai_generated": True, "ai_model": q.ai_model}
            for q in rows if include_solutions and q.solution
        },
    }


def _policy(row: TestAssignment) -> dict[str, Any]:
    return {"delivery_mode": row.delivery_mode or "online", "max_attempts": row.max_attempts or 1,
            "duration_min": row.duration_min, "result_visibility": row.result_visibility if row.result_visibility in ("after_release", "immediate") else "after_release"}


def _reaches(viewer: StudentViewer) -> ColumnElement[bool]:
    """The assignments a signed-in student is a target of: their batch's, and any that names their email."""
    reach = []
    if viewer.batch_id is not None:
        reach.append(TestAssignment.batch_id == viewer.batch_id)
    if viewer.email:
        reach.append(select(Recipient.id).where(
            Recipient.assignment_id == TestAssignment.id, Recipient.email == viewer.email,
        ).exists())
    return or_(*reach) if reach else false()


def _recipients(db: Session, rows: list[TestAssignment], keys: dict[str, str] | None = None) -> dict[int, list[str]]:
    """Emails of the student-list rows, in the order added; one read, none when every row is a batch's."""
    ids = [row.id for row in rows if row.batch_id is None]
    out: dict[int, list[str]] = {}
    if ids:
        for assignment_id, email, key in db.execute(select(Recipient.assignment_id, Recipient.email, Recipient.student_key).where(
            Recipient.assignment_id.in_(ids)).order_by(Recipient.id)):
            out.setdefault(assignment_id, []).append(email)
            if keys is not None and key:
                keys[email] = key
    return out


def _taken(db: Session, test_id: int, emails: list[str], *, skip: int | None = None) -> list[str]:
    """Emails already on another student-list assignment of this test."""
    query = select(Recipient.email).join(TestAssignment, TestAssignment.id == Recipient.assignment_id).where(
        TestAssignment.test_id == test_id, TestAssignment.batch_id.is_(None), Recipient.email.in_(emails))
    if skip is not None:
        query = query.where(TestAssignment.id != skip)
    taken = set(db.scalars(query))
    return [email for email in emails if email in taken]


def _check_taken(db: Session, test_id: int, emails: list[str], *, skip: int | None = None) -> None:
    taken = _taken(db, test_id, emails, skip=skip)
    if taken:
        raise ApiError(409, f"{', '.join(taken)} already {'has' if len(taken) == 1 else 'have'} this test "
                       "in another student list; edit that assignment instead.", "already_assigned_students")


def _assignment_stats(db: Session, rows: list[TestAssignment], emails: dict[int, list[str]] | None = None,
                      recipient_keys: dict[str, str] | None = None) -> dict[int, dict[str, Any]]:
    stats = {row.id: dict(started=0, submitted=0, expired=0, printed_sheets=0, eligible=None, not_started=[]) for row in rows}
    if not stats:
        return stats
    recipient_keys = recipient_keys if recipient_keys is not None else {}
    if emails is None:
        emails = _recipients(db, rows, recipient_keys)
    ids = list(stats)
    seen = {row.id: set() for row in rows}
    sessions = list(db.scalars(select(TestAttemptSession).where(TestAttemptSession.assignment_id.in_(ids))))
    practice_tests.expire_sessions(db, sessions)
    for session in sessions:
        seen[session.assignment_id].add(session.student_key)
        field = {"in_progress": "started", "submitted": "submitted", "expired": "expired"}.get(session.status)
        if field:
            stats[session.assignment_id][field] += 1
    for attempt in db.execute(select(TestAttempt.assignment_id, TestAttempt.student_name, TestAttempt.roll_no,
                                     StudentSubmission.student_ref).outerjoin(
        StudentSubmission, StudentSubmission.id == TestAttempt.submission_id).where(
        TestAttempt.assignment_id.in_(ids), TestAttempt.session_id.is_(None)
    )):
        stats[attempt.assignment_id]["submitted"] += 1
        seen[attempt.assignment_id].add(attempt.student_ref or student_ref_for(attempt.student_name, attempt.roll_no))
    batch_ids = {row.batch_id for row in rows if row.batch_id is not None}
    roster: dict[int, dict[str, str]] = {}
    for sheet in db.execute(select(StudentSubmission.assignment_id, StudentSubmission.batch_id,
                                   StudentSubmission.student_ref, StudentSubmission.student_name,
                                   StudentSubmission.status, StudentSubmission.origin, EvaluationResult.total_marks)
                            .outerjoin(EvaluationResult, EvaluationResult.submission_id == StudentSubmission.id)
                            .where(or_(StudentSubmission.assignment_id.in_(ids), StudentSubmission.batch_id.in_(batch_ids)),
                                   visibility.staff_visible_clause()).order_by(StudentSubmission.id)):
        key = student_key(sheet)
        if sheet.status == "COMPLETED" and sheet.total_marks and sheet.total_marks > 0:
            roster.setdefault(sheet.batch_id, {})[key] = sheet.student_name
        if sheet.assignment_id in stats:
            seen[sheet.assignment_id].add(key)
            if sheet.status == "COMPLETED" and sheet.origin != "assignment":
                stats[sheet.assignment_id]["printed_sheets"] += 1
    rostered: dict[int, list[BatchStudent]] = {}
    for student in db.scalars(select(BatchStudent).where(BatchStudent.batch_id.in_(batch_ids)).order_by(BatchStudent.id)):
        rostered.setdefault(student.batch_id, []).append(student)
    for row in rows:
        if row.batch_id in rostered:  # a saved roster: its students, matched by email, else by name or roll number
            eligible = rostered[row.batch_id]
            missing = [s.name for s in eligible if not ({
                s.email, recipient_keys.get(s.email or ""), student_ref_for(s.email or s.name),
                student_ref_for(s.name), student_ref_for(s.name, s.roll_no),
            } & seen[row.id])]
        elif row.batch_id is not None:
            eligible = roster.get(row.batch_id, {})
            missing = [name for key, name in eligible.items() if key not in seen[row.id]]
        else:
            eligible = emails.get(row.id, [])
            missing = [email for email in eligible if not (
                {email, student_ref_for(email), recipient_keys.get(email)} & seen[row.id]
            )]
        stats[row.id]["eligible"] = len(eligible)
        stats[row.id]["not_started"] = sorted(missing, key=str.casefold)[:50]
    return stats


def _assignment_out(db: Session, row: TestAssignment, batch: Batch | None,
                    stats: dict[str, Any] | None = None, emails: list[str] | None = None) -> AssignmentOut:
    if stats is None:
        recipient_keys: dict[str, str] = {}
        recipients = _recipients(db, [row], recipient_keys)
        stats = _assignment_stats(db, [row], recipients, recipient_keys)[row.id]
        if emails is None:
            emails = recipients.get(row.id, [])
    return AssignmentOut(id=row.id, test_id=row.test_id, batch_id=row.batch_id,
                         batch_name=batch.name if batch else None,
                         target="batch" if row.batch_id is not None else "students",
                         student_emails=emails if emails is not None else _recipients(db, [row]).get(row.id, []),
                         due_date=row.due_date, **_policy(row),
                         **stats)


def _pdf(data: bytes, test: PracticeTest, what: str) -> Response:
    slug = re.sub(r"[^a-z0-9]+", "-", test.title.lower()).strip("-")[:60] or "test"
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{slug}-{test.id}-{what}.pdf"'})


@router.post("/api/tests", response_model=TestOut, response_model_exclude_unset=True)
def create_test(body: TestInput, db: DbSession, include_key: bool = False,
                audience: Annotated[Literal["student"] | None, Query(alias="for")] = None) -> dict[str, Any]:
    """Draw a test (POST /api/question-bank/tests: same validation, seed and errors) and save it."""
    if body.origin == "student" and not body.student_key:
        raise ApiError(422, "Invalid test request - a student's test needs student_key.", "invalid_request")
    counts = body.blueprint or question_bank.PATTERNS.get(body.pattern) or {}
    if sum(counts.values()) > MAX_RUBRIC_QUESTIONS:
        raise ApiError(422, f"Invalid test request - at most {MAX_RUBRIC_QUESTIONS} questions.", "invalid_request")
    if body.exclude_seen and body.student_key:
        seen_tests = set(db.scalars(select(TestAttempt.test_id).join(
            StudentSubmission, StudentSubmission.id == TestAttempt.submission_id).where(
                StudentSubmission.student_ref == body.student_key)))
        legacy = db.scalars(select(TestAttempt.test_id).outerjoin(
            StudentSubmission, StudentSubmission.id == TestAttempt.submission_id).where(
                StudentSubmission.student_ref.is_(None),
                func.student_ref_for(TestAttempt.student_name, TestAttempt.roll_no) == body.student_key))
        seen_tests.update(legacy)
        seen_tests.update(db.scalars(select(TestAttemptSession.test_id).where(
            TestAttemptSession.student_key == body.student_key)))
        seen_tests.update(db.scalars(select(PracticeTest.id).where(
            PracticeTest.origin == "student", PracticeTest.student_key == body.student_key)))
        excluded = set(body.exclude_qids)
        for previous in db.scalars(select(PracticeTest).where(PracticeTest.id.in_(seen_tests))):
            excluded.update(previous.qids)
        body = body.model_copy(update={"exclude_qids": sorted(excluded)})
    try:
        drawn = question_bank_routes.create_test(body, db)
    except ApiError as exc:
        if body.exclude_seen and body.student_key and exc.code == "not_enough_questions":
            raise ApiError(422, exc.detail + " Not enough questions you have not seen yet: turn off Leave out "
                           "questions I have seen, or widen the chapters or years.", exc.code) from exc
        raise
    for question in drawn["questions"]:
        if len(question["options"]) > 4:
            raise ApiError(422, f"Invalid test request - {question['qid']} has more than 4 options; "
                           "saved tests support only A-D.", "invalid_request")
        question["options"] = question["options"] + [""] * (4 - len(question["options"]))
    if not include_key or audience == "student":
        drawn.pop("answer_key", None)
        drawn.pop("solutions", None)
    practice = body.blueprint is not None
    qids = [q["qid"] for q in drawn["questions"]]
    by_qid = {q.qid: q for q in db.scalars(select(BankQuestion).where(BankQuestion.qid.in_(qids)))}
    snapshot = practice_tests.content_snapshot([by_qid[qid] for qid in qids])
    approved = body.origin == "student"
    test = PracticeTest(
        title=" ".join(body.title.split()) or ("Practice test" if practice else "Mock test"),
        kind="practice" if practice else "mock", pattern=None if practice else body.pattern,
        blueprint=drawn["blueprint"], seed=drawn["seed"], qids=[q["qid"] for q in drawn["questions"]],
        filters={
            "chapters": body.chapters, "difficulties": body.difficulties, "years": body.years,
            "include_out_of_syllabus": body.include_out_of_syllabus, "include_flagged": body.include_flagged,
        },
        origin=body.origin, student_key=body.student_key if body.origin == "student" else None,
        objective=body.objective or ("practice" if practice else "full_mock"),
        status="approved" if approved else "draft", approved_by="student (own practice)" if approved else None,
        approved_at=practice_tests.now() if approved else None, delivery_format=body.delivery_format,
        content_snapshot=snapshot, content_hash=sha256_json(snapshot), action_id=body.action_id,
        prior_submission_id=body.prior_submission_id,
    )
    db.add(test)
    db.commit()
    return {**drawn, **_head(test, drawn["total"])}


@router.get("/api/tests", response_model=list[TestSummary])
def list_tests(
    db: DbSession, viewer: Viewer, origin: TestOriginLit | None = None, student_key: StudentKeyQuery = None,
    branch_id: int | None = None,
) -> list[TestSummary]:
    """branch_id (the owner's branch picker) keeps only that branch's batch assignments, and drops tests
    assigned elsewhere only; unassigned tests are shared by every branch."""
    query = select(PracticeTest).order_by(PracticeTest.id.desc())
    if origin == "staff":
        query = query.where((PracticeTest.origin.is_(None)) | (PracticeTest.origin == "staff"))
    elif origin == "student":
        query = query.where(PracticeTest.origin == "student")
    if student_key is not None:
        query = query.where(PracticeTest.student_key == student_key)
    tests = db.scalars(query).all()
    rows = db.execute(
        select(TestAssignment, Batch).outerjoin(Batch, Batch.id == TestAssignment.batch_id)
        .where(TestAssignment.test_id.in_([test.id for test in tests]))
        .order_by(TestAssignment.due_date, TestAssignment.id)
    ).all()
    if branch_id is not None:
        elsewhere = {row.test_id for row, _batch in rows}
        rows = [(row, batch) for row, batch in rows if batch is not None and batch.branch_id == branch_id]
        elsewhere -= {row.test_id for row, _batch in rows}
        tests = [test for test in tests if test.id not in elsewhere]
    assigned: dict[int, list[AssignmentOut]] = {}
    recipient_keys: dict[str, str] = {}
    emails = _recipients(db, [row for row, _batch in rows], recipient_keys)
    stats = _assignment_stats(db, [row for row, _batch in rows], emails, recipient_keys)
    for row, batch in rows:
        own_stats = {**stats[row.id], "not_started": []} if viewer else stats[row.id]
        assigned.setdefault(row.test_id, []).append(_assignment_out(db, row, batch, own_stats,
                                                                  [] if viewer else emails.get(row.id, [])))
    return [
        TestSummary(id=t.id, title=t.title, kind=t.kind, total=len(t.qids), created_at=t.created_at,
                    assignments=assigned.get(t.id, []), origin=t.origin or "staff", student_key=t.student_key,
                    **_lifecycle(t))
        for t in tests
    ]


@router.get("/api/assignments", response_model=list[AssignedTest])
def list_assigned(
    db: DbSession, viewer: Viewer, batch_id: int | None = None, student_key: StudentKeyQuery = None,
) -> list[AssignedTest]:
    """Assignments by due date, reaching the signed-in student's batch or email. Staff can filter
    one batch with batch_id; student_key adds that student's latest attempt through each assignment."""
    query = (
        select(TestAssignment, Batch, PracticeTest)
        .outerjoin(Batch, Batch.id == TestAssignment.batch_id)
        .join(PracticeTest, PracticeTest.id == TestAssignment.test_id)
        .order_by(TestAssignment.due_date, TestAssignment.id)
    )
    if viewer is not None:
        student_key = viewer.student_key
        if viewer.batch_id is None and not viewer.email:
            return []
        query = query.where(_reaches(viewer))
    elif batch_id is not None:
        query = query.where(TestAssignment.batch_id == batch_id)
    rows = db.execute(query).all()
    latest: dict[int, TestAttempt] = {}
    ids = [row.id for row, _b, _t in rows]
    if student_key is not None and rows:
        attempts = db.scalars(
            select(TestAttempt).outerjoin(StudentSubmission, StudentSubmission.id == TestAttempt.submission_id)
            .outerjoin(TestAttemptSession, TestAttemptSession.id == TestAttempt.session_id)
            .where(TestAttempt.assignment_id.in_(ids),
                   func.coalesce(StudentSubmission.student_ref, TestAttemptSession.student_key,
                                 func.student_ref_for(TestAttempt.student_name, TestAttempt.roll_no)) == student_key)
            .order_by(TestAttempt.id)
        ).all()
        for attempt in attempts:  # oldest first, so the latest wins
            if attempt.assignment_id is not None:
                latest[attempt.assignment_id] = attempt
    sessions_by_assignment: dict[int, list[TestAttemptSession]] = {}
    used_by_assignment: dict[int, int] = {}
    if student_key and ids:
        sessions = list(db.scalars(select(TestAttemptSession).where(
            TestAttemptSession.assignment_id.in_(ids), TestAttemptSession.student_key == student_key)))
        practice_tests.expire_sessions(db, sessions)
        for session in sessions:
            sessions_by_assignment.setdefault(session.assignment_id, []).append(session)
            if session.status in ("submitted", "expired"):
                used_by_assignment[session.assignment_id] = used_by_assignment.get(session.assignment_id, 0) + 1
        for older in db.scalars(select(TestAttempt).where(
            TestAttempt.assignment_id.in_(ids), TestAttempt.session_id.is_(None))):
            if student_ref_for(older.student_name, older.roll_no) == student_key:
                used_by_assignment[older.assignment_id] = used_by_assignment.get(older.assignment_id, 0) + 1
    sheet_ids = {attempt.submission_id for attempt in latest.values() if attempt.submission_id is not None}
    sheets = {sheet.id: sheet for sheet in db.scalars(select(StudentSubmission).options(
        joinedload(StudentSubmission.result)).where(StudentSubmission.id.in_(sheet_ids)))} if sheet_ids else {}
    # A legacy attempt may reference a sheet filed through a different assignment.
    extra_ids = {sheet.assignment_id for sheet in sheets.values() if sheet.assignment_id is not None} - set(ids)
    _extra_assignments = list(db.scalars(select(TestAssignment).where(TestAssignment.id.in_(extra_ids)))) if extra_ids else []
    tests_with_attempts = {test.id: test for row, _batch, test in rows if row.id in latest}
    qids = {qid for test in tests_with_attempts.values() for qid in test.qids}
    bonuses = dict(db.execute(select(BankQuestion.qid, BankQuestion.bonus).where(
        BankQuestion.qid.in_(qids))).all()) if qids else {}
    scorable = {test_id: _scorable_qids(test, bonuses) for test_id, test in tests_with_attempts.items()}
    out = []
    for row, batch, test in rows:
        attempt = latest.get(row.id)
        sessions = sessions_by_assignment.get(row.id, [])
        active = next((s for s in sessions if s.status == "in_progress"), None)
        used = used_by_assignment.get(row.id, 0)
        policy = _policy(row)
        access = "open"
        if policy["delivery_mode"] == "offline":
            access = "offline"
        elif active:
            access = "in_progress"
        elif used >= policy["max_attempts"]:
            access = "submitted" if attempt else "no_attempts_left"
        elif _past_due(row):
            access = "past_due"
        withheld = _withheld(db, row, attempt, sheets=sheets) if attempt else False
        out.append(AssignedTest(
            assignment_id=row.id, test_id=test.id, title=test.title, kind=test.kind, total=len(test.qids),
            duration_min=row.duration_min or practice_tests.duration_min(test), batch_id=row.batch_id,
            batch_name=batch.name if batch else None, target="batch" if row.batch_id is not None else "students",
            due_date=row.due_date,
            delivery_mode=policy["delivery_mode"], max_attempts=policy["max_attempts"],
            result_visibility=policy["result_visibility"], objective=_lifecycle(test)["objective"],
            attempts_used=used, access=access, deadline_at=active.deadline_at if active else None,
            attempt=AssignedAttempt(
                id=attempt.id, score=0 if withheld else attempt.score, max_score=0 if withheld else attempt.max_score,
                submission_id=attempt.submission_id, submitted_at=attempt.submitted_at,
                result_withheld=withheld, partial_attempt=_partial(db, test, attempt, scorable=scorable[test.id]),
            ) if attempt else None,
        ))
    return out


def _paper_open(db: Session, row: TestAssignment, viewer: StudentViewer) -> bool:
    """An assignment's printable paper is for the student once it cannot be started online any more:
    an on-paper assignment, a closed one, or one whose attempts are used up."""
    if row.delivery_mode == "offline" or _past_due(row):
        return True
    return practice_tests.attempts_used(db, row.id, viewer.student_key) >= (row.max_attempts or 1)


def _student_access(db: Session, test: PracticeTest, viewer: StudentViewer | None, *, paper: bool = False) -> None:
    """A signed-in student (viewer) reads a test only when it is their own practice or assigned to them or
    their batch. The paper of a timed online assignment stays closed until the student can no longer start it,
    so nobody reads the questions before the clock starts. No viewer (staff, open API): unchanged."""
    if viewer is None or (test.origin == "student" and test.student_key == viewer.student_key):
        return
    rows = list(db.scalars(select(TestAssignment).where(
        TestAssignment.test_id == test.id, _reaches(viewer))))
    if not rows:
        raise ApiError(404, "This test is not one of your practice tests or assigned to you or your batch.", "unknown_test")
    if paper and not any(_paper_open(db, row, viewer) for row in rows):
        raise ApiError(403, "This test is taken online against the clock. The questions open when you press Start test.",
                       "paper_online_only")


@router.get("/api/tests/{test_id}", response_model=TestOut, response_model_exclude_unset=True)
def get_test(
    test_id: int, db: DbSession, viewer: Viewer, audience: Annotated[Literal["student"] | None, Query(alias="for")] = None,
    include_key: bool = False,
) -> dict[str, Any]:
    test = _test(db, test_id)
    _student_access(db, test, viewer)
    if viewer is not None:
        audience = "student"
    rows = practice_tests.questions(db, test)
    out = {**_head(test, len(rows)), "questions": [
        {**question_bank_routes._question(q), "options": practice_tests.question_options(q)} for q in rows
    ]}
    return {**out, **_key(rows, include_solutions=True)} if include_key and audience != "student" else out


def _code(test: PracticeTest) -> str | None:
    return str(test.id) if test.id < 1000 or test.content_hash else None


@router.get("/api/tests/{test_id}/paper.pdf", response_class=Response, responses=PDF)
def paper_pdf(test_id: int, db: DbSession, viewer: Viewer) -> Response:
    test = _test(db, test_id)
    _student_access(db, test, viewer, paper=True)
    rows = practice_tests.questions(db, test)
    data = qp_pdf.paper_pdf(test.title, rows, duration_min=practice_tests.duration_min(test), code=_code(test),
                            version=_lifecycle(test)["content_version"])
    return _pdf(data, test, "paper")


@router.get("/api/tests/{test_id}/key.pdf", response_class=Response, responses=PDF)
def key_pdf(
    test_id: int, db: DbSession, audience: Annotated[Literal["student"] | None, Query(alias="for")] = None,
) -> Response:
    test = _test(db, test_id)
    if audience == "student":
        raise ApiError(403, "Answer keys are available from the staff view.", "key_not_available")
    rows = practice_tests.questions(db, test)
    entries = [(n, [] if q.bonus else list(q.answer), q.section) for n, q in enumerate(rows, start=1)]
    return _pdf(qp_pdf.key_pdf(test.title, entries, code=_code(test), version=_lifecycle(test)["content_version"]), test, "key")


@router.post("/api/tests/{test_id}/assignments", response_model=AssignmentOut)
def assign_test(test_id: int, body: AssignmentInput, db: DbSession) -> AssignmentOut:
    test = _test(db, test_id)
    if (test.status or "approved") != "approved":
        raise ApiError(409, "Approve this test before assigning it.", "test_not_approved")
    batch = None
    if body.batch_id is not None:
        batch = db.get(Batch, body.batch_id)
        if batch is None:
            raise ApiError(422, f"Batch {body.batch_id} does not exist.", "unknown_batch")
        existing = db.scalar(select(TestAssignment).where(TestAssignment.test_id == test.id,
                                                         TestAssignment.batch_id == batch.id))
        if existing is not None:
            raise ApiError(409, "This batch already has this test; change its date or rules instead.", "already_assigned")
    else:
        _check_taken(db, test.id, body.student_emails)
    row = TestAssignment(test_id=test.id, batch_id=body.batch_id,
                         **body.model_dump(exclude={"batch_id", "due_date", "student_emails"}))
    row.due_date = body.due_date.isoformat()
    db.add(row)
    if body.student_emails is not None:
        db.flush()
        db.add_all(Recipient(assignment_id=row.id, email=email) for email in body.student_emails)
    db.commit()
    return _assignment_out(db, row, batch, emails=body.student_emails or [])


@router.get("/api/tests/{test_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(test_id: int, db: DbSession) -> list[AssignmentOut]:
    _test(db, test_id)
    rows = db.execute(
        select(TestAssignment, Batch).outerjoin(Batch, Batch.id == TestAssignment.batch_id)
        .where(TestAssignment.test_id == test_id).order_by(TestAssignment.due_date, TestAssignment.id)
    ).all()
    recipient_keys: dict[str, str] = {}
    emails = _recipients(db, [row for row, _batch in rows], recipient_keys)
    stats = _assignment_stats(db, [row for row, _batch in rows], emails, recipient_keys)
    return [_assignment_out(db, row, batch, stats[row.id], emails.get(row.id, [])) for row, batch in rows]


@router.post("/api/tests/{test_id}/approve", response_model=TestSummary)
def approve_test(test_id: int, body: TestApproveInput, db: DbSession) -> TestSummary:
    test = _test(db, test_id)
    if (test.status or "approved") != "approved":
        reviewer = " ".join(body.reviewer_name.split())
        if not reviewer:
            raise ApiError(422, "A reviewer name is required.", "invalid_request")
        test.status, test.approved_by, test.approved_at = "approved", reviewer, practice_tests.now()
        db.commit()
    return TestSummary(id=test.id, title=test.title, kind=test.kind, total=len(test.qids),
                       created_at=test.created_at, assignments=list_assignments(test_id, db),
                       origin=test.origin or "staff", student_key=test.student_key, **_lifecycle(test))


@router.patch("/api/tests/{test_id}/assignments/{assignment_id}", response_model=AssignmentOut)
def patch_assignment(test_id: int, assignment_id: int, body: AssignmentPatch, db: DbSession) -> AssignmentOut:
    _test(db, test_id)
    row = db.get(TestAssignment, assignment_id)
    if row is None or row.test_id != test_id:
        raise ApiError(404, "This assignment does not belong to this test.", "unknown_assignment")
    changes = body.model_dump(exclude_unset=True)
    if "student_emails" in changes:
        emails = changes.pop("student_emails")
        if emails is None:
            raise ApiError(422, "student_emails cannot be empty.", "invalid_request")
        if row.batch_id is not None:
            raise ApiError(422, "A batch assignment has no student list; assign the students separately.", "invalid_request")
        _check_taken(db, test_id, emails, skip=row.id)
        existing = list(db.scalars(select(Recipient).where(Recipient.assignment_id == row.id).order_by(Recipient.id)))
        kept = {recipient.email for recipient in existing}
        for recipient in existing:
            if recipient.email not in emails:
                db.delete(recipient)
        db.add_all(Recipient(assignment_id=row.id, email=email) for email in emails if email not in kept)
    for field, value in changes.items():
        if value is None and field != "duration_min":
            raise ApiError(422, f"{field} cannot be empty.", "invalid_request")
        setattr(row, field, value.isoformat() if field == "due_date" else value)
    db.commit()
    return _assignment_out(db, row, db.get(Batch, row.batch_id) if row.batch_id is not None else None)


def _assignment(db: Session, test: PracticeTest, assignment_id: int | None) -> TestAssignment | None:
    row = db.get(TestAssignment, assignment_id) if assignment_id is not None else None
    if assignment_id is not None and (row is None or row.test_id != test.id):
        raise ApiError(422, f"Assignment {assignment_id} is not an assignment of this test.", "unknown_assignment")
    return row


def _past_due(row: TestAssignment) -> bool:
    return practice_tests.now().astimezone(IST).date().isoformat() > row.due_date


def _eligible(db: Session, row: TestAssignment, viewer: StudentViewer | None) -> None:
    if viewer is None:
        raise ApiError(403, "Only students can attempt an assignment.", "students_only")
    if row.batch_id is None:
        recipient = db.scalar(select(Recipient).where(
            Recipient.assignment_id == row.id, Recipient.email == viewer.email)) if viewer.email else None
        if recipient is None:
            raise ApiError(403, "This test was assigned to named students. Sign in with the email your teacher used.",
                           "not_eligible")
        recipient.student_key = viewer.student_key
    elif row.batch_id != viewer.batch_id:
        target, own = db.get(Batch, row.batch_id), db.get(Batch, viewer.batch_id) if viewer.batch_id else None
        raise ApiError(403, f"This test is for batch {target.name} ({row.batch_id}); your batch is "
                       f"{own.name if own else 'unassigned'} ({viewer.batch_id}).", "not_eligible")
    if row.delivery_mode == "offline":
        raise ApiError(409, "Hand the answer sheet to your teacher for this offline assignment.", "offline_assignment")


def _check_due(row: TestAssignment) -> None:
    if _past_due(row):
        raise ApiError(409, f"This assignment was due on {row.due_date}.", "past_due")


def _session(db: Session, test_id: int, token: str | None) -> TestAttemptSession | None:
    row = db.scalar(select(TestAttemptSession).where(TestAttemptSession.test_id == test_id,
                                                    TestAttemptSession.attempt_token == token)) if token else None
    if row is not None:
        practice_tests.expire_sessions(db, [row])
    return row


def _owns(session: TestAttemptSession, viewer: StudentViewer | None) -> None:
    if viewer is not None and session.student_key != viewer.student_key:
        raise ApiError(403, "This attempt belongs to another student.", "not_your_attempt")


def _in_time(session: TestAttemptSession) -> None:
    if session.status == "expired":
        raise ApiError(409, "The attempt's time and saving grace period have ended.", "attempt_expired")


def _own_practice(test: PracticeTest, viewer: StudentViewer | None) -> None:
    if viewer is not None and (test.origin != "student" or test.student_key != viewer.student_key):
        raise ApiError(403, "Open this test through an assignment from your teacher. Only your own practice can be taken without one.",
                       "not_your_test")


def _start_out(db: Session, test: PracticeTest, session: TestAttemptSession,
               assignment: TestAssignment | None) -> AttemptStartOut:
    return AttemptStartOut(attempt_token=session.attempt_token, status=session.status, started_at=session.started_at,
                           deadline_at=session.deadline_at,
                           duration_min=(assignment.duration_min if assignment else None) or practice_tests.duration_min(test),
                           answers=session.answers, saved_at=session.saved_at,
                           attempts_used=practice_tests.attempts_used(db, assignment.id, session.student_key) if assignment else 0,
                           max_attempts=(assignment.max_attempts or 1) if assignment else None)


@router.post("/api/tests/{test_id}/attempts/start", response_model=AttemptStartOut)
def start_attempt(test_id: int, body: AttemptStartInput, db: DbSession, viewer: Viewer) -> AttemptStartOut:
    with _SESSION_LOCK:
        test = _test(db, test_id)
        assignment = _assignment(db, test, body.assignment_id)
        if assignment is None:
            _own_practice(test, viewer)
        if assignment is not None:
            _eligible(db, assignment, viewer)
            _check_due(assignment)
            sessions = list(db.scalars(select(TestAttemptSession).where(
                TestAttemptSession.assignment_id == assignment.id, TestAttemptSession.student_key == viewer.student_key)))
            practice_tests.expire_sessions(db, sessions)
            active = next((s for s in sessions if s.status == "in_progress"), None)
            if active:
                return _start_out(db, test, active, assignment)
            if practice_tests.attempts_used(db, assignment.id, viewer.student_key) >= (assignment.max_attempts or 1):
                raise ApiError(409, "No attempts remain for this assignment.", "no_attempts_left")
        existing = _session(db, test.id, body.attempt_token)
        if existing is not None:
            _owns(existing, viewer)
            if existing.assignment_id != body.assignment_id:
                raise ApiError(409, "Use a new token to start this assignment.", "not_started")
            return _start_out(db, test, existing, assignment)
        if assignment is None and viewer is not None:
            sessions = list(db.scalars(select(TestAttemptSession).where(
                TestAttemptSession.test_id == test.id, TestAttemptSession.assignment_id.is_(None),
                TestAttemptSession.student_key == viewer.student_key).order_by(TestAttemptSession.id)))
            practice_tests.expire_sessions(db, sessions)
            active = next((s for s in sessions if s.status == "in_progress"), None)
            if active is not None:
                return _start_out(db, test, active, assignment)
        name = uploads.validate_student_name(viewer.name if viewer else body.student_name)
        roll = None if viewer else " ".join((body.roll_no or "").split()) or None
        started = practice_tests.now()
        duration = (assignment.duration_min if assignment else None) or practice_tests.duration_min(test)
        session = TestAttemptSession(test_id=test.id, assignment_id=assignment.id if assignment else None,
                                     student_key=viewer.student_key if viewer else student_ref_for(name, roll),
                                     student_name=name, roll_no=roll, attempt_token=body.attempt_token,
                                     status="in_progress", started_at=started,
                                     deadline_at=started + timedelta(minutes=duration), answers={})
        db.add(session)
        db.commit()
        return _start_out(db, test, session, assignment)


@router.get("/api/tests/{test_id}/attempts/active", response_model=AttemptStartOut | None)
def active_attempt(test_id: int, db: DbSession, viewer: Viewer, assignment_id: int | None = None) -> AttemptStartOut | None:
    """The signed-in student's attempt in progress at this test (or assignment), started on any device,
    without starting one: null when there is none. Shown before Start so the student resumes it."""
    if viewer is None:
        raise ApiError(403, "Only a signed-in student has an attempt in progress.", "students_only")
    with _SESSION_LOCK:
        test = _test(db, test_id)
        _student_access(db, test, viewer)
        assignment = _assignment(db, test, assignment_id)
        query = select(TestAttemptSession).where(TestAttemptSession.test_id == test.id,
                                                 TestAttemptSession.student_key == viewer.student_key)
        query = query.where(TestAttemptSession.assignment_id == assignment.id) if assignment is not None             else query.where(TestAttemptSession.assignment_id.is_(None))
        sessions = list(db.scalars(query.order_by(TestAttemptSession.id)))
        practice_tests.expire_sessions(db, sessions)
        active = next((row for row in sessions if row.status == "in_progress"), None)
        return _start_out(db, test, active, assignment) if active is not None else None


@router.put("/api/tests/{test_id}/attempts/{token}", response_model=AttemptSaveOut)
def save_attempt(test_id: int, token: str, body: AttemptSaveInput, db: DbSession, viewer: Viewer) -> AttemptSaveOut:
    with _SESSION_LOCK:
        test = _test(db, test_id)
        session = _session(db, test.id, token)
        if session is None:
            raise ApiError(409, "Start this attempt before saving answers.", "not_started")
        _owns(session, viewer)
        if session.assignment_id is not None:
            assignment = _assignment(db, test, session.assignment_id)
            _eligible(db, assignment, viewer)
            _check_due(assignment)
        _in_time(session)
        if session.status != "in_progress":
            raise ApiError(409, "This attempt has already been submitted.", "attempt_submitted")
        session.answers = practice_tests.clean_answers(practice_tests.questions(db, test), body.answers)
        session.saved_at = practice_tests.now()
        db.commit()
        return AttemptSaveOut(status=session.status, saved_at=session.saved_at, deadline_at=session.deadline_at)


def _scorable_qids(test: PracticeTest, bonuses: dict[str, bool]) -> list[str]:
    """The same ordered, non-bonus question list as questions(), using only its metadata."""
    snapshot = test.content_snapshot
    items = snapshot.get("questions", []) if isinstance(snapshot, dict) else snapshot or []
    saved = {item["qid"]: item for item in items}
    return [qid for qid in test.qids if (qid in saved or qid in bonuses)
            and not saved.get(qid, {}).get("bonus", bonuses.get(qid))]


def _partial(db: Session, test: PracticeTest, attempt: TestAttempt, *, scorable: list[str] | None = None) -> bool:
    if scorable is None:
        scorable = [q.qid for q in practice_tests.questions(db, test) if not q.bonus]
    return attempt_scope.is_partial_attempt(sum(bool(attempt.answers.get(qid)) for qid in scorable), len(scorable))


def _withheld(db: Session, assignment: TestAssignment | None, attempt: TestAttempt, *,
               sheets: dict[int, StudentSubmission] | None = None) -> bool:
    if assignment is None or assignment.result_visibility == "immediate":
        return False
    sheet = (db.get(StudentSubmission, attempt.submission_id) if sheets is None else sheets.get(attempt.submission_id)
             ) if attempt.submission_id else None
    return sheet is None or not visibility.student_marks_visible(db, sheet)


def _action(db: Session, action_id: int | None, student_key: str,
            viewer: StudentViewer | None = None) -> PlanAction | None:
    from routers.action_routes import _can_view

    row = db.get(PlanAction, action_id) if action_id is not None else None
    if action_id is not None and (row is None or row.student_key != student_key or not _can_view(db, row, viewer)):
        raise ApiError(422, "This action does not belong to this student.", "unknown_action")
    return row


def _complete_action(db: Session, action: PlanAction | None, attempt: TestAttempt, partial: bool) -> bool | None:
    if action is None:
        return None
    if action.status == "done" and action.completion_type == "evidence":
        return True
    if partial:
        return False
    action.status, action.completed_at, action.completion_type = "done", practice_tests.now(), "evidence"
    action.evidence_attempt_id, action.evidence_submission_id = attempt.id, attempt.submission_id
    action.pending_key = None
    db.commit()
    return True


@router.post("/api/tests/{test_id}/attempts", response_model=AttemptOut, response_model_exclude_unset=True)
def submit_attempt(
    test_id: int, body: AttemptInput, background_tasks: BackgroundTasks, db: DbSession, viewer: Viewer, include_key: bool = False,
    include_solutions: bool = False,
    audience: Annotated[Literal["student"] | None, Query(alias="for")] = None,
) -> dict[str, Any]:
    """Score an online attempt and file it as a sheet; the report is ready once the background run
    completes (GET /api/results/{submission_id})."""
    test = _test(db, test_id)
    with _SESSION_LOCK if body.assignment_id is not None or db.scalar(select(TestAttemptSession.id).where(
        TestAttemptSession.test_id == test.id, TestAttemptSession.attempt_token == body.attempt_token)) else nullcontext():
        assignment = _assignment(db, test, body.assignment_id)
        session = _session(db, test.id, body.attempt_token)
        if assignment is not None:
            _eligible(db, assignment, viewer)
            if session is None or session.assignment_id != assignment.id or session.student_key != viewer.student_key:
                raise ApiError(409, "Start this assignment before submitting it.", "not_started")
        elif session is not None and session.assignment_id is not None:
            raise ApiError(409, "Submit this attempt through its assignment.", "not_started")
        if assignment is None:
            _own_practice(test, viewer)
        if session is not None:
            _owns(session, viewer)
            if assignment is not None and session.status != "submitted":
                _check_due(assignment)
            _in_time(session)
        if session is None or session.status != "submitted":
            if assignment is not None:
                _check_due(assignment)
                if practice_tests.attempts_used(db, assignment.id, viewer.student_key) >= (assignment.max_attempts or 1):
                    raise ApiError(409, "No attempts remain for this assignment.", "no_attempts_left")
        name = uploads.validate_student_name(session.student_name if session else viewer.name if viewer else body.student_name)
        roll = None if viewer else session.roll_no if session else " ".join((body.roll_no or "").split()) or None
        ref = viewer.student_key if viewer else student_ref_for(name, roll)
        action = _action(db, body.action_id if body.action_id is not None else test.action_id, ref, viewer)
        rows = practice_tests.questions(db, test)
        submitted_answers = session.answers if session is not None and "answers" not in body.model_fields_set else body.answers
        answers = practice_tests.clean_answers(rows, submitted_answers)
        attempt, created = practice_tests.record_attempt(
            db, test, rows, answers, student_name=name, roll_no=roll,
            assignment=assignment, started_at=session.started_at if session else body.started_at,
            attempt_token=body.attempt_token, session=session,
            viewer_batch_id=viewer.batch_id if viewer else None, student_ref=ref,
            origin="assignment" if assignment else "student" if viewer or test.origin == "student" else None,
        )
        if action is not None:
            sheet = db.get(StudentSubmission, attempt.submission_id) if attempt.submission_id else None
            _action(db, action.id, (sheet.student_ref if sheet else None) or student_ref_for(
                attempt.student_name, attempt.roll_no), viewer)
        partial = _partial(db, test, attempt)
        completed = _complete_action(db, action, attempt, partial)
    if created:
        background_tasks.add_task(
            pipeline.process_submission, attempt.submission_id, mode=pipeline.MODE_EVALUATION_ONLY,
            reason=practice_tests.RUN_REASON,
        )
    withheld = bool(viewer and _withheld(db, assignment, attempt))
    out = {
        "id": attempt.id, "score": attempt.score, "max_score": attempt.max_score, "correct": attempt.correct,
        "wrong": attempt.wrong, "blank": attempt.blank, "per_section": attempt.per_section,
        "submission_id": attempt.submission_id,
        "result_withheld": withheld, "partial_attempt": partial, "action_completed": completed,
        **(_key(rows, include_solutions=include_solutions and viewer is None and audience != "student")
           if include_key and audience != "student" else {"answer_key": {}, "solutions": {}}),
    }
    if withheld:
        out.update(score=0, max_score=0, correct=0, wrong=0, blank=0, per_section={}, answer_key={}, solutions={})
    return out


@router.get("/api/tests/{test_id}/attempts", response_model=list[AttemptRow])
def list_attempts(test_id: int, db: DbSession) -> list[TestAttempt]:
    _test(db, test_id)
    practice_tests.expire_sessions(db, list(db.scalars(select(TestAttemptSession).where(TestAttemptSession.test_id == test_id))))
    return list(db.scalars(select(TestAttempt).outerjoin(StudentSubmission, StudentSubmission.id == TestAttempt.submission_id)
        .where(TestAttempt.test_id == test_id, visibility.staff_visible_clause()).order_by(TestAttempt.id.desc())))
