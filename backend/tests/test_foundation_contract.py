"""Foundation migrations, shared rules and additive API contracts."""
from __future__ import annotations

import sqlite3
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import get_args
from urllib.parse import quote

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine, select

from tests.test_contract import INTERFACES, UNIONS, check_interface
from tests.test_migrations import _build_legacy_db, _columns, _indexes

NEW_COLUMNS = {
    "student_submissions": {
        "origin", "shared_with_institute", "test_id", "assignment_id", "self_reported_started_at",
        "self_reported_finished_at", "test_conditions", "low_confidence_answers",
    },
    "practice_tests": {
        "objective", "status", "approved_by", "approved_at", "delivery_format", "content_snapshot",
        "content_hash", "action_id", "prior_submission_id",
    },
    "test_assignments": {"delivery_mode", "max_attempts", "duration_min", "result_visibility"},
    "test_attempts": {"session_id"},
    "plan_actions": {
        "reason", "priority", "estimate_min", "completion_type", "evidence_submission_id", "evidence_attempt_id",
    },
}
SESSION_COLUMNS = {
    "id", "test_id", "assignment_id", "student_key", "student_name", "roll_no", "attempt_token",
    "status", "started_at", "deadline_at", "answers", "saved_at", "attempt_id",
}


@pytest.fixture
def foundation_legacy(isolated_env, monkeypatch):
    path = isolated_env / "foundation_legacy.db"
    _build_legacy_db(path)
    with sqlite3.connect(path) as conn:
        conn.executescript("""
            CREATE TABLE practice_tests (
                id INTEGER PRIMARY KEY, title VARCHAR(200), kind VARCHAR(16), pattern VARCHAR(32),
                blueprint JSON, filters JSON, seed INTEGER, qids JSON, created_at DATETIME,
                origin VARCHAR(16), student_key VARCHAR(160)
            );
            CREATE TABLE test_assignments (
                id INTEGER PRIMARY KEY, test_id INTEGER, batch_id INTEGER, due_date VARCHAR(10),
                created_at DATETIME, UNIQUE(test_id, batch_id)
            );
            CREATE TABLE test_attempts (
                id INTEGER PRIMARY KEY, test_id INTEGER, assignment_id INTEGER, student_name VARCHAR(120),
                roll_no VARCHAR(40), answers JSON, score INTEGER, max_score INTEGER, correct INTEGER,
                wrong INTEGER, blank INTEGER, per_section JSON, submission_id INTEGER, started_at DATETIME,
                submitted_at DATETIME, attempt_token VARCHAR(64)
            );
            CREATE TABLE plan_actions (
                id INTEGER PRIMARY KEY, student_key VARCHAR(160), submission_id INTEGER, title VARCHAR(300),
                chapter VARCHAR(200), subject VARCHAR(200), kind VARCHAR(16), status VARCHAR(16),
                due_date VARCHAR(10), created_at DATETIME, completed_at DATETIME, pending_key VARCHAR(64)
            );
        """)
        for test_id, origin in ((1, None), (2, "student"), (3, "staff")):
            conn.execute(
                "INSERT INTO practice_tests (id, title, kind, blueprint, filters, seed, qids, created_at, origin) "
                "VALUES (?, 'Legacy test', 'practice', '{}', '{}', 1, '[]', '2026-11-20 10:00:00', ?)",
                (test_id, origin),
            )
            conn.execute(
                "INSERT INTO test_attempts (id, test_id, assignment_id, submission_id) VALUES (?, ?, ?, ?)",
                (test_id, test_id, 1 if test_id == 1 else None, test_id),
            )
        conn.execute("INSERT INTO test_assignments (id, test_id, batch_id, due_date) VALUES (1, 1, 1, '2026-12-20')")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{path.as_posix()}")
    return path


def test_every_foundation_column_and_session_table_migrate_idempotently(foundation_legacy):
    import database

    path = foundation_legacy
    before = _columns(path)
    for table, columns in NEW_COLUMNS.items():
        assert not columns.intersection(before[table])
    assert "test_attempt_sessions" not in before
    database.init_db()
    after = _columns(path)
    registered = {(table, column) for table, column, _ddl in database.MIGRATION_COLUMNS}
    for table, columns in NEW_COLUMNS.items():
        assert columns <= set(after[table])
        assert {(table, column) for column in columns} <= registered
        orm = database.Base.metadata.tables[table]
        assert all(orm.c[column].nullable for column in columns)
    assert set(after["test_attempt_sessions"]) == SESSION_COLUMNS
    assert {
        "ix_attempt_sessions_token", "ix_student_submissions_test_id",
        "ix_test_attempt_sessions_test_id", "ix_test_attempt_sessions_student_key",
    } <= _indexes(path)
    assert "ix_attempt_sessions_token" in database.UNIQUE_INDEXES
    with sqlite3.connect(path) as conn:
        token_index = {row[1]: row[2] for row in conn.execute('PRAGMA index_list("test_attempt_sessions")')}
        assert token_index["ix_attempt_sessions_token"] == 1
        assert conn.execute("SELECT shared_with_institute, low_confidence_answers FROM student_submissions "
                            "WHERE id = 1").fetchone() == (0, 0)
        assert conn.execute("SELECT count(*) FROM student_submissions").fetchone()[0] == 3
    database.init_db()
    assert _columns(path) == after
    assert database._ensure_columns(database.get_engine()) == []


def test_backfill_assignment_student_and_staff_attempts_and_preserve_links(foundation_legacy):
    import database

    database.init_db()
    with sqlite3.connect(foundation_legacy) as conn:
        assert conn.execute("SELECT test_id, assignment_id, origin FROM student_submissions ORDER BY id").fetchall() == [
            (1, 1, "assignment"), (2, None, "student"), (3, None, None),
        ]
        conn.execute("UPDATE test_attempts SET test_id = 3, assignment_id = NULL WHERE id = 1")
    database.init_db()
    with sqlite3.connect(foundation_legacy) as conn:
        assert conn.execute("SELECT test_id, assignment_id, origin FROM student_submissions WHERE id = 1").fetchone() == (
            1, 1, "assignment",
        )


def test_backfill_quietly_skips_absent_legacy_tables_and_columns():
    from database import _backfill_submission_attempts

    engine = create_engine("sqlite://")
    try:
        _backfill_submission_attempts(engine)
        with engine.begin() as conn:
            conn.exec_driver_sql("CREATE TABLE student_submissions (id INTEGER PRIMARY KEY)")
        _backfill_submission_attempts(engine)
    finally:
        engine.dispose()


def test_session_defaults_and_unique_tokens(foundation_legacy):
    import database
    from sqlalchemy.exc import IntegrityError

    database.init_db()
    with database.SessionLocal() as db:
        session = database.TestAttemptSession(
            test_id=1, student_key="learner", student_name="Learner", attempt_token="once",
            deadline_at=datetime.now(timezone.utc) + timedelta(minutes=20),
        )
        db.add(session)
        db.commit()
        assert session.status == "in_progress" and session.answers == {}
        assert session.started_at.tzinfo == timezone.utc and session.saved_at is None
        db.add(database.TestAttemptSession(
            test_id=1, student_key="other", student_name="Other", attempt_token="once",
            deadline_at=session.deadline_at,
        ))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_visibility_truth_table_and_sql_filter(client):
    import database
    import visibility

    with database.SessionLocal() as db:
        expected = []
        for origin in (None, "staff", "student", "assignment"):
            for shared in (None, False, True):
                sub = database.StudentSubmission(
                    student_name="Learner", student_ref="learner", original_filename="sheet.pdf",
                    mime_type="application/pdf", batch_id=1, rubric_id=client.test_rubric_id,
                    origin=origin, shared_with_institute=shared, is_demo=False,
                )
                db.add(sub)
                db.flush()
                # Explicit NULL models an older stored row despite the insert default.
                sub.shared_with_institute = shared
                db.flush()
                private = origin == "student" and not shared
                assert visibility.origin_of(sub) == (origin or "staff")
                assert visibility.is_private_practice(sub) == private
                assert visibility.is_staff_visible(sub) == (not private)
                assert visibility.owns(sub, "learner", False)
                assert not visibility.owns(sub, "other", False)
                assert not visibility.owns(sub, "learner", True)
                if not private:
                    expected.append(sub.id)
        visible = list(db.scalars(select(database.StudentSubmission.id).where(visibility.staff_visible_clause())))
        assert visible == expected


@pytest.mark.parametrize("origin", [None, "staff", "student", "assignment"])
@pytest.mark.parametrize("release", [None, "PROVISIONAL", "RELEASED"])
@pytest.mark.parametrize("policy", [None, "after_release", "immediate", "missing"])
def test_student_marks_visibility(origin, release, policy):
    from visibility import student_marks_visible

    sub = SimpleNamespace(
        origin=origin, assignment_id=1, test_id=1, result=None if release is None else SimpleNamespace(release_status=release),
    )
    assignment = None if policy == "missing" else SimpleNamespace(result_visibility=policy, test_id=1)
    db = SimpleNamespace(get=lambda _model, _id: assignment)
    expected = origin == "student" or policy == "immediate" or release == "RELEASED"
    assert student_marks_visible(db, sub) == expected
    sub.assignment_id = None
    assert student_marks_visible(db, sub) == (origin == "student" or release == "RELEASED")


@pytest.mark.parametrize("answered,scorable,partial", [(0, 0, False), (89, 180, True), (90, 180, False),
                                                        (0, 1, True), (1, 1, False), (1, 3, True), (2, 3, False)])
def test_partial_attempt_threshold(answered, scorable, partial):
    from attempt_scope import is_partial_attempt

    assert is_partial_attempt(answered, scorable) == partial


def test_partial_counts_and_results_leave_bonus_questions_out():
    from attempt_scope import is_partial_counts, is_partial_result

    assert not is_partial_counts({"attempted": 90, "total_questions": 200, "bonus": 20})
    assert is_partial_counts({"attempted": 89, "total_questions": 200, "bonus": 20})
    assert not is_partial_counts({"attempted": 0, "total_questions": 20, "bonus": 20})
    questions = [{"result_kind": "right", "student_answer": "A"}] * 90
    questions += [{"result_kind": "blank"}] * 90 + [{"result_kind": "bonus"}] * 20
    assert not is_partial_result(SimpleNamespace(question_evaluations=questions))
    questions[0] = {"result_kind": "blank"}
    assert is_partial_result(SimpleNamespace(question_evaluations=questions))


@pytest.fixture
def viewer_client(monkeypatch):
    from errors import install_error_handlers
    from internal_auth import optional_student_viewer, student_viewer

    monkeypatch.setenv("INTERNAL_API_TOKEN", "test-internal-token")
    app = FastAPI()
    install_error_handlers(app)

    @app.get("/required")
    def required(viewer=Depends(student_viewer)):
        return asdict(viewer)

    @app.get("/optional")
    def optional(viewer=Depends(optional_student_viewer)):
        return asdict(viewer) if viewer is not None else None

    with TestClient(app) as client:
        yield client


def _viewer_headers(**overrides):
    headers = {
        "X-3iLens-Internal-Token": "test-internal-token", "X-3iLens-Student-Key": "learner",
        "X-3iLens-Student-Name": quote("Learner नाम", safe=""),
        "X-3iLens-Student-Batch": "2", "X-3iLens-Student-Demo": "1",
    }
    headers.update(overrides)
    return headers


def test_internal_auth_rejects_missing_wrong_and_empty_tokens(viewer_client):
    for headers in ({}, {"X-3iLens-Internal-Token": "wrong"}, {"X-3iLens-Internal-Token": ""}):
        response = viewer_client.get("/required", headers=headers)
        assert response.status_code == 401
        assert response.json()["code"] == "internal_only"
    assert viewer_client.get("/optional").json() is None
    assert viewer_client.get("/optional", headers={"X-3iLens-Student-Key": "untrusted"}).json() is None
    for token in ("wrong", ""):
        response = viewer_client.get("/optional", headers={"X-3iLens-Internal-Token": token})
        assert response.status_code == 401 and response.json()["code"] == "internal_only"
    response = viewer_client.get("/required", headers={"X-3iLens-Internal-Token": "test-internal-token"})
    assert response.status_code == 422 and response.json()["code"] == "invalid_viewer"


def test_internal_auth_parses_viewer_and_optional_identity(viewer_client):
    expected = {"student_key": "learner", "name": "Learner नाम", "batch_id": 2, "is_demo": True}
    expected["email"] = None
    for path in ("/required", "/optional"):
        response = viewer_client.get(path, headers=_viewer_headers())
        assert response.status_code == 200 and response.json() == expected
    headers = _viewer_headers(**{"X-3iLens-Student-Demo": "0"})
    del headers["X-3iLens-Student-Batch"]
    response = viewer_client.get("/required", headers=headers)
    assert response.json()["batch_id"] is None and response.json()["is_demo"] is False


@pytest.mark.parametrize("overrides", [{"X-3iLens-Student-Key": ""}, {"X-3iLens-Student-Batch": "abc"},
                                       {"X-3iLens-Student-Batch": "1.5"}, {"X-3iLens-Student-Demo": "yes"}])
def test_internal_auth_invalid_viewer_is_422(viewer_client, overrides):
    response = viewer_client.get("/required", headers=_viewer_headers(**overrides))
    assert response.status_code == 422 and response.json()["code"] == "invalid_viewer"


def test_rubric_without_exam_meta_preserves_its_hash(client):
    import database
    import hashing
    import rubric_store
    from schemas import RubricContentIn

    legacy = {
        "name": "Legacy key", "subject": "Biology",
        "questions": [{"question": 1, "topic": "Genetics", "subject": "Biology", "max_marks": 4,
                       "expected_answer": "An allele", "grading_criteria": ["Name the allele"], "effort_hours": 1}],
    }
    old_hash = hashing.rubric_hash(legacy)
    for extra in ({}, {"exam_meta": None}):
        content = RubricContentIn.model_validate({**legacy, **extra})
        assert content.model_dump(exclude_none=True) == legacy
        with database.SessionLocal() as db:
            rubric = rubric_store.create_rubric(db, content)
            assert rubric.rubric_hash == old_hash and rubric.content == legacy
    content = RubricContentIn.model_validate({**legacy, "exam_meta": {"exam": "NEET", "year": 2026}})
    assert hashing.rubric_hash(content.model_dump(exclude_none=True)) != old_hash


def test_submissions_api_retains_contract_and_reports_new_column_values(client):
    import database

    now = datetime.now(timezone.utc) - timedelta(hours=1)
    with database.SessionLocal() as db:
        sub = database.StudentSubmission(
            student_name="Foundation Learner", original_filename="sheet.pdf", mime_type="application/pdf",
            batch_id=1, rubric_id=client.test_rubric_id, origin="assignment", shared_with_institute=True,
            test_id=7, assignment_id=3, self_reported_started_at=now,
            self_reported_finished_at=now + timedelta(minutes=30), test_conditions="Quiet room",
            low_confidence_answers=2,
        )
        db.add(sub)
        db.commit()
        sid = sub.id
    response = client.get("/api/submissions")
    assert response.status_code == 200
    body = next(item for item in response.json() if item["id"] == sid)
    check_interface(body, "Submission")
    assert body["origin"] == "assignment" and body["shared_with_institute"] is True
    assert body["test_id"] == 7 and body["assignment_id"] == 3 and body["withheld"] is False
    assert body["low_confidence_answers"] == 2 and body["test_conditions"] == "Quiet room"
    assert datetime.fromisoformat(body["self_reported_started_at"].replace("Z", "+00:00")) == now
    with database.SessionLocal() as db:
        sub = db.get(database.StudentSubmission, sid)
        sub.origin = sub.shared_with_institute = sub.low_confidence_answers = None
        db.commit()
    body = next(item for item in client.get("/api/submissions").json() if item["id"] == sid)
    assert body["origin"] == "staff" and body["shared_with_institute"] is False and body["low_confidence_answers"] == 0


def test_new_named_unions_match_typescript():
    import schemas

    for name in (
        "SubmissionOrigin", "WithheldReason", "TestObjective", "TestStatus", "DeliveryMode", "PaperFormat",
        "ResultVisibility", "AttemptSessionStatus", "AssignedAccess", "AssignmentTarget", "ActionPriority", "CompletionType",
        "ReleaseCheckId", "EvidenceLevel",
    ):
        assert set(get_args(getattr(schemas, name))) == UNIONS[name]


def test_existing_contract_additions_have_defaults_and_are_optional_in_typescript():
    import schemas

    fields = {
        "Submission": ("SubmissionOut", NEW_COLUMNS["student_submissions"] | {"withheld"}),
        "ResultPending": ("ResultPendingOut", {"withheld"}),
        "ScoringControls": ("ScoringControls", {"key_source"}),
        "RubricContent": ("RubricContentIn", {"exam_meta"}),
        "ReleaseInput": ("ReleaseInput", {"confirmations"}),
        "ExcludedStudents": ("ExcludedStudents", {"incomplete"}),
        "CohortChapter": ("CohortChapter", {"confidence", "suppressed"}),
        "CohortItem": ("CohortItem", {"students_wrong", "students_blank"}),
        "TestInput": ("TestInput", {"objective", "delivery_format", "exclude_seen", "action_id", "prior_submission_id"}),
        "AssignmentInput": ("AssignmentInput", NEW_COLUMNS["test_assignments"] | {"batch_id", "student_emails"}),
        "AssignmentOut": ("AssignmentOut", NEW_COLUMNS["test_assignments"] | {"started", "submitted", "expired", "printed_sheets", "target", "student_emails"}),
        "AssignmentPatch": ("AssignmentPatch", {"student_emails"}),
        "AttemptInput": ("AttemptInput", {"action_id"}),
        "AttemptOut": ("AttemptOut", {"result_withheld", "partial_attempt", "action_completed"}),
        "AssignedAttempt": ("AssignedAttempt", {"result_withheld", "partial_attempt"}),
        "AssignedTest": ("AssignedTest", {"delivery_mode", "max_attempts", "attempts_used", "result_visibility", "access", "objective", "deadline_at", "target"}),
        "StudentActionInput": ("StudentActionInput", {"reason", "priority", "estimate_min"}),
        "StudentActionPatch": ("StudentActionPatch", {"reason"}),
        "StudentAction": ("StudentActionOut", NEW_COLUMNS["plan_actions"]),
    }
    for name in ("TestSummary", "TestOut"):
        fields[name] = (name, {"objective", "status", "approved_by", "approved_at", "delivery_format", "content_version", "action_id"})
    for ts_name, (py_name, additions) in fields.items():
        model = getattr(schemas, py_name)
        for field in additions:
            assert not model.model_fields[field].is_required(), f"{py_name}.{field} needs a default"
            assert INTERFACES[ts_name][field][0], f"{ts_name}.{field} must be optional"


def test_self_report_time_validation(monkeypatch):
    import schemas

    now = datetime(2026, 12, 9, 10, tzinfo=timezone.utc)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now

    monkeypatch.setattr(schemas, "datetime", Clock)
    start = now - timedelta(hours=12)
    report = schemas.SelfReportInput(self_reported_started_at=start, self_reported_finished_at=now)
    assert report.self_reported_started_at == start
    assert schemas.SelfReportInput(self_reported_started_at=now + timedelta(minutes=5))
    assert schemas.SelfReportInput(self_reported_started_at=start.replace(tzinfo=None)).self_reported_started_at == start
    for values in (
        {"self_reported_started_at": now, "self_reported_finished_at": now},
        {"self_reported_started_at": now, "self_reported_finished_at": now - timedelta(seconds=1)},
        {"self_reported_started_at": start - timedelta(seconds=1), "self_reported_finished_at": now},
        {"self_reported_started_at": now + timedelta(minutes=5, seconds=1)},
        {"self_reported_finished_at": now + timedelta(minutes=5, seconds=1)},
        {"test_conditions": "x" * 301},
    ):
        with pytest.raises(ValidationError):
            schemas.SelfReportInput(**values)


def test_input_bounds_and_patch_field_presence():
    import schemas

    assert schemas.AssignmentPatch().model_fields_set == set()
    assert schemas.AssignmentPatch(due_date=None).model_fields_set == {"due_date"}
    assert schemas.StudentActionInput(title="Study", kind="practice", reason="  Review errors  ").reason == "Review errors"
    cases = [
        (schemas.AssignmentInput, {"batch_id": 1, "due_date": "2026-12-20", "max_attempts": 0}),
        (schemas.AssignmentInput, {"batch_id": 1, "due_date": "2026-12-20", "max_attempts": 4}),
        (schemas.AssignmentPatch, {"duration_min": 4}), (schemas.AssignmentPatch, {"duration_min": 301}),
        (schemas.StudentActionInput, {"title": "Study", "kind": "practice", "estimate_min": 601}),
        (schemas.StudentActionInput, {"title": "Study", "kind": "practice", "reason": "x" * 301}),
        (schemas.TestApproveInput, {"reviewer_name": ""}),
        (schemas.AttemptStartInput, {"attempt_token": "x" * 65}),
        (schemas.ExamMetaIn, {"year": 1979}), (schemas.ExamMetaIn, {"year": 2101}),
        (schemas.SelfReviewInput, {"action": "rescan"}),
    ]
    for model, values in cases:
        with pytest.raises(ValidationError):
            model(**values)
