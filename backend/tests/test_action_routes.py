"""Pending actions (routers/action_routes.py): do it later, complete, reschedule, by date."""
from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

import database
from errors import install_error_handlers
from hashing import student_ref_for
from routers import action_routes

KEY = "NEET-07"


@pytest.fixture
def api(client):
    """The action routes on their own app, over the database the main app's start-up created."""
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(action_routes.router)
    with TestClient(app) as test_client:
        test_client.rubric_id = client.test_rubric_id
        yield test_client


def _submission(api, name: str = "Asha Rao", roll: str | None = "neet-07") -> int:
    with database.SessionLocal() as db:
        sub = database.StudentSubmission(
            student_name=name, student_ref=student_ref_for(name, roll), original_filename="sheet.pdf",
            mime_type="application/pdf", batch_id=db.scalar(select(database.Batch.id)), rubric_id=api.rubric_id,
        )
        db.add(sub)
        db.commit()
        return sub.id


def _post(api, key: str = KEY, **body):
    return api.post(f"/api/students/{key}/actions", json={"kind": "practice", **body})


def _pending(api, key: str = KEY) -> list[dict]:
    response = api.get(f"/api/students/{key}/actions")
    assert response.status_code == 200
    return response.json()


def test_student_action_reads_and_changes_use_trusted_identity(api):
    from tests.test_practice_tests import student_headers

    own = _post(api, key="asha", title="Own action").json()
    other = _post(api, key="ben", title="Other action").json()
    headers = student_headers()
    assert [row["id"] for row in api.get("/api/students/ben/actions", headers=headers).json()] == [own["id"]]
    response = api.patch(f"/api/actions/{other['id']}", headers=headers, json={"status": "done"})
    assert response.status_code == 404 and response.json()["code"] == "unknown_action"
    assert api.patch(f"/api/actions/{own['id']}", headers=headers, json={"status": "done"}).status_code == 200


def test_legacy_duplicate_actions_are_presented_once_and_completed_together(api):
    with database.SessionLocal() as db:
        for key in ("old-report-one", "old-report-two"):
            db.add(database.PlanAction(student_key=KEY, title="Same practice", kind="practice", status="pending",
                                       pending_key=key))
        db.commit()
    rows = _pending(api)
    assert len(rows) == 1
    assert api.patch(f"/api/actions/{rows[0]['id']}", json={"status": "done"}).status_code == 200
    assert _pending(api) == []
    with database.SessionLocal() as db:
        assert db.query(database.PlanAction).count() == 2


def test_action_access_checks_linked_submission_ownership_and_privacy(api):
    from tests.test_practice_tests import student_headers

    report = _submission(api)
    action = _post(api, title="Private practice action", submission_id=report).json()
    with database.SessionLocal() as db:
        sub = db.get(database.StudentSubmission, report)
        sub.origin, sub.shared_with_institute = "student", False
        db.commit()
    assert _pending(api) == []
    for body in ({"status": "done"}, {"due_date": "2026-12-20"}, {"status": "pending"}):
        response = api.patch(f"/api/actions/{action['id']}", json=body)
        assert response.status_code == 404 and response.json()["code"] == "unknown_action"
    assert _post(api, title="Another private action", submission_id=report).status_code == 404
    headers = student_headers("Asha Rao", KEY)
    assert [row["id"] for row in api.get(f"/api/students/{KEY}/actions", headers=headers).json()] == [action["id"]]
    demo = {**headers, "X-3iLens-Student-Demo": "1"}
    assert api.get(f"/api/students/{KEY}/actions", headers=demo).json() == []
    assert api.patch(f"/api/actions/{action['id']}", headers=demo, json={"status": "done"}).status_code == 404
    with database.SessionLocal() as db:
        assert db.get(database.PlanAction, action["id"]).status == "pending"
        db.get(database.StudentSubmission, report).shared_with_institute = True
        db.commit()
    assert [row["id"] for row in _pending(api)] == [action["id"]]


def test_startup_consolidates_legacy_actions_preserving_metadata_and_links(api):
    old_report, new_report = _submission(api), _submission(api)
    with database.SessionLocal() as db:
        first = database.PlanAction(student_key=KEY, submission_id=old_report, title="Practise Waves",
            kind="practice", status="pending", pending_key="old-report-key", reason="After class", estimate_min=30)
        second = database.PlanAction(student_key=KEY, submission_id=new_report, title="Practise Waves",
            kind="practice", status="pending", pending_key="new-report-key", due_date="2026-12-20", priority="high")
        done = database.PlanAction(student_key=KEY, title="Practise Waves", kind="practice", status="done",
                                   completion_type="evidence", evidence_submission_id=old_report)
        db.add_all([first, second, done])
        db.flush()
        first_id, second_id, done_id = first.id, second.id, done.id
        linked = database.PracticeTest(title="Linked check", kind="practice", blueprint={}, seed=1, qids=[], action_id=second.id)
        db.add(linked)
        db.commit()
        linked_id = linked.id
    database.init_db()
    database.init_db()
    with database.SessionLocal() as db:
        rows = list(db.scalars(select(database.PlanAction).where(database.PlanAction.status == "pending")))
        assert len(rows) == 1 and rows[0].id == first_id
        row = rows[0]
        assert row.submission_id == new_report
        assert (row.reason, row.estimate_min, row.priority, row.due_date) == ("After class", 30, "high", "2026-12-20")
        assert row.pending_key == action_routes.pending_identity(KEY, "practice", None, None, "Practise Waves")
        assert db.get(database.PlanAction, second_id) is None
        assert db.get(database.PracticeTest, linked_id).action_id == first_id
        assert db.get(database.PlanAction, done_id).evidence_submission_id == old_report


def test_later_actions_list_by_due_date_with_undated_last(api):
    sub = _submission(api)
    _post(api, title="Practise Waves", chapter="Waves", subject="Physics", submission_id=sub, due_date="2026-12-20")
    _post(api, title="Review Q4 and Q9", kind="review")
    created = _post(api, title="Practise Hydrocarbons", chapter="Hydrocarbons", subject="Chemistry", due_date="2026-12-01")
    assert created.status_code == 201
    body = created.json()
    assert body["status"] == "pending" and body["student_key"] == KEY and body["completed_at"] is None
    assert body["due_date"] == "2026-12-01" and body["subject"] == "Chemistry"
    assert [a["title"] for a in _pending(api)] == ["Practise Hydrocarbons", "Practise Waves", "Review Q4 and Q9"]
    assert _pending(api, "SOMEONE-ELSE") == []


def test_the_same_pending_action_again_moves_its_date_instead_of_adding_a_row(api):
    first = _post(api, title="Practise Waves", chapter="Waves", due_date="2026-12-10").json()
    again = _post(api, title="Practise Waves", chapter="Waves", due_date="2026-12-12")
    assert again.status_code == 200
    assert again.json()["id"] == first["id"] and again.json()["due_date"] == "2026-12-12"
    assert len(_pending(api)) == 1
    # Another chapter or kind is another action.
    assert _post(api, title="Practise Waves", chapter="Optics").status_code == 201
    assert _post(api, title="Practise Waves", chapter="Waves", kind="review").status_code == 201
    assert len(_pending(api)) == 3


def test_complete_reopen_and_reschedule(api):
    action = _post(api, title="Practise Waves", due_date="2026-12-10").json()
    done = api.patch(f"/api/actions/{action['id']}", json={"status": "done"}).json()
    assert done["status"] == "done" and done["completed_at"] and done["due_date"] == "2026-12-10"
    assert done["completion_type"] == "self_reported"
    assert done["evidence_submission_id"] is None and done["evidence_attempt_id"] is None
    assert _pending(api) == []
    assert [a["id"] for a in api.get(f"/api/students/{KEY}/actions", params={"status": "done"}).json()] == [action["id"]]

    reopened = api.patch(f"/api/actions/{action['id']}", json={"status": "pending", "due_date": "2026-12-15"}).json()
    assert reopened["status"] == "pending" and reopened["completed_at"] is None and reopened["due_date"] == "2026-12-15"
    assert reopened["completion_type"] is None
    # Only the fields sent change; null clears the date.
    assert api.patch(f"/api/actions/{action['id']}", json={}).json()["due_date"] == "2026-12-15"
    assert api.patch(f"/api/actions/{action['id']}", json={"due_date": None}).json()["due_date"] is None


def test_do_it_now_records_a_done_action_and_closes_the_same_pending_one(api):
    now = _post(api, title="Review Q4 and Q9", kind="review", status="done")
    assert now.status_code == 201 and now.json()["status"] == "done" and now.json()["completed_at"]
    assert now.json()["completion_type"] == "self_reported"
    later = _post(api, title="Practise Waves", chapter="Waves", due_date="2026-12-10").json()
    closed = _post(api, title="Practise Waves", chapter="Waves", status="done")
    assert closed.status_code == 200 and closed.json()["id"] == later["id"] and closed.json()["status"] == "done"
    assert _pending(api) == []


def test_errors(api):
    sub = _submission(api, "Ravi Kumar", roll=None)
    missing = _post(api, title="Practise Waves", submission_id=999)
    assert missing.status_code == 404 and missing.json()["code"] == "unknown_submission"
    other = _post(api, title="Practise Waves", submission_id=sub)
    assert other.status_code == 422 and other.json()["code"] == "student_mismatch"
    assert _post(api, "ravi-kumar", title="Practise Waves", submission_id=sub).status_code == 201
    unknown = api.patch("/api/actions/999", json={"status": "done"})
    assert unknown.status_code == 404 and unknown.json()["code"] == "unknown_action"
    for bad in ({"title": "  "}, {"title": "x", "kind": "teach"}, {"title": "x", "due_date": "10/12/2026"},
                {"title": "x", "status": "skipped"}):
        assert _post(api, **bad).status_code == 422, bad
    assert api.get(f"/api/students/{KEY}/actions", params={"status": "all"}).status_code == 422


def test_pending_action_identity_includes_subject(api):
    body = {"title": "Practise Thermodynamics", "chapter": "Thermodynamics"}
    physics = _post(api, **body, subject="Physics", due_date="2026-12-10").json()
    chemistry = _post(api, **body, subject="Chemistry", due_date="2026-12-12")
    assert chemistry.status_code == 201 and chemistry.json()["id"] != physics["id"]
    assert [(a["subject"], a["due_date"]) for a in _pending(api)] == [
        ("Physics", "2026-12-10"), ("Chemistry", "2026-12-12"),
    ]
    again = _post(api, **body, subject="Chemistry", due_date="2026-12-15")
    assert again.status_code == 200 and again.json()["id"] == chemistry.json()["id"]
    assert _pending(api)[0]["due_date"] == "2026-12-10"


@pytest.mark.parametrize(("reports", "chapter", "subject"), [
    ("none", None, None), ("same", "Waves", "Physics"), ("different", "Waves", "Physics"),
])
def test_concurrent_identical_pending_creates_reuse_one_row(api, monkeypatch, reports, chapter, subject):
    from concurrent.futures import ThreadPoolExecutor
    import threading

    barrier, local = threading.Barrier(2), threading.local()
    scalar = database.Session.scalar
    sub = _submission(api) if reports != "none" else None
    newer = _submission(api) if reports == "different" else sub

    def after_lookup(db, statement, *args, **kwargs):
        result = scalar(db, statement, *args, **kwargs)
        if result is None and "plan_actions.status" in str(statement) and not getattr(local, "waited", False):
            local.waited = True
            barrier.wait(timeout=10)
        return result

    monkeypatch.setattr(database.Session, "scalar", after_lookup)
    body = {"title": "Practise Waves", "chapter": chapter, "subject": subject,
            "reason": "After class", "priority": "high", "estimate_min": 35, "due_date": "2026-12-20"}
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(lambda report: _post(api, **body, submission_id=report), [sub, newer]))
    assert sorted(r.status_code for r in responses) == [200, 201], [r.text for r in responses]
    assert responses[0].json()["id"] == responses[1].json()["id"]
    assert len(_pending(api)) == 1
    with database.SessionLocal() as db:
        row = db.query(database.PlanAction).one()
        assert row.pending_key == action_routes.pending_identity(KEY, "practice", chapter, subject, body["title"])
        assert row.submission_id == newer
        assert (row.reason, row.priority, row.estimate_min, row.due_date) == ("After class", "high", 35, "2026-12-20")
    action_id = responses[0].json()["id"]
    assert api.patch(f"/api/actions/{action_id}", json={"status": "done"}).status_code == 200
    replacement = _post(api, **body, submission_id=newer)
    assert replacement.status_code == 201 and replacement.json()["id"] != action_id
    reopened = api.patch(f"/api/actions/{action_id}", json={"status": "pending"})
    assert reopened.status_code == 200 and reopened.json()["id"] == replacement.json()["id"]
    assert len(_pending(api)) == 1


def test_deferring_across_reports_reuses_the_action_and_keeps_the_newer_report(api):
    first_report, newer_report = _submission(api), _submission(api)
    body = {"title": "Practise Waves", "chapter": "Waves", "subject": "Physics"}
    first = _post(api, **body, submission_id=first_report, due_date="2026-12-10",
                  reason="After my class", priority="high", estimate_min=30).json()
    again = _post(api, **body, submission_id=newer_report, due_date="2026-12-15")
    assert again.status_code == 200
    saved = again.json()
    assert saved["id"] == first["id"] and saved["submission_id"] == newer_report
    assert saved["due_date"] == "2026-12-15" and saved["reason"] == "After my class"
    assert saved["priority"] == "high" and saved["estimate_min"] == 30
    older = _post(api, **body, submission_id=first_report, due_date="2026-12-17", reason="New reason")
    assert older.json()["submission_id"] == newer_report
    assert older.json()["reason"] == "New reason"
    assert len(_pending(api)) == 1


def test_the_same_chapter_from_two_reports_is_one_action_although_the_titles_differ(api):
    first_report, newer_report = _submission(api), _submission(api)
    chapter = {"chapter": "Dual Nature of Radiation and Matter", "subject": "Physics"}
    first = _post(api, **chapter, title="Practise Dual Nature: behind the 8 you skipped",
                  submission_id=first_report, due_date="2026-12-11", reason="After class")
    again = _post(api, **chapter, title="Practise Dual Nature: behind the 1 you skipped",
                  submission_id=newer_report, due_date="2026-12-12")
    assert first.status_code == 201 and again.status_code == 200
    assert again.json()["id"] == first.json()["id"]
    rows = _pending(api)
    assert len(rows) == 1 and rows[0]["title"] == "Practise Dual Nature: behind the 1 you skipped"
    assert rows[0]["due_date"] == "2026-12-12" and rows[0]["reason"] == "After class"
    untitled = _post(api, title="Review your marked answers", kind="review")
    other = _post(api, title="Review the skipped questions", kind="review")
    assert untitled.json()["id"] != other.json()["id"]


def test_a_kept_action_stays_listed_for_the_student_when_its_report_is_withheld(api):
    from tests.test_practice_tests import student_headers

    report = _submission(api)
    with database.SessionLocal() as db:
        db.add(database.PlanAction(student_key=KEY, submission_id=report, title="Practise Waves", chapter="Waves",
                                   subject="Physics", kind="practice", status="pending", due_date="2026-12-11"))
        db.commit()
    headers = student_headers("Asha Rao", KEY)
    rows = api.get(f"/api/students/{KEY}/actions", headers=headers).json()
    assert [row["chapter"] for row in rows] == ["Waves"]  # the institute report is not released
    assert _post(api, title="Practise Optics", chapter="Optics", submission_id=report).status_code == 201  # staff
    response = api.post(f"/api/students/{KEY}/actions", headers=headers,
                        json={"kind": "practice", "title": "Practise Optics", "chapter": "Optics", "submission_id": report})
    assert response.status_code == 404  # a student cannot plan from marks they cannot see yet


def test_reason_priority_estimate_round_trip_and_reason_can_be_cleared(api):
    action = _post(api, title="Review Waves", kind="review", reason="  After class  ",
                   priority="low", estimate_min=20).json()
    assert (action["reason"], action["priority"], action["estimate_min"]) == ("After class", "low", 20)
    assert _pending(api) == [action]
    changed = api.patch(f"/api/actions/{action['id']}", json={"reason": "Tomorrow after class"}).json()
    assert changed["reason"] == "Tomorrow after class"
    assert api.patch(f"/api/actions/{action['id']}", json={}).json()["reason"] == "Tomorrow after class"
    assert api.patch(f"/api/actions/{action['id']}", json={"reason": None}).json()["reason"] is None
    assert _post(api, title="Review Waves", kind="review", reason="Another reason").json()["reason"] == "Another reason"
    assert _post(api, title="Review Waves", kind="review", reason=None).json()["reason"] is None
    for bad in ({"reason": "x" * 301}, {"priority": "urgent"}, {"estimate_min": 4}, {"estimate_min": 601}):
        assert _post(api, title="Bad action", **bad).status_code == 422


def test_evidence_completion_survives_manual_done_and_reopening_clears_evidence(api):
    report = _submission(api)
    action = _post(api, title="Practise Waves", submission_id=report).json()
    with database.SessionLocal() as db:
        row = db.get(database.PlanAction, action["id"])
        row.status, row.completion_type = "done", "evidence"
        row.completed_at, row.pending_key = database.utcnow(), None
        row.evidence_submission_id, row.evidence_attempt_id = report, 42
        db.commit()
    listed = api.get(f"/api/students/{KEY}/actions", params={"status": "done"}).json()[0]
    assert (listed["completion_type"], listed["evidence_submission_id"], listed["evidence_attempt_id"]) == ("evidence", report, 42)
    unchanged = api.patch(f"/api/actions/{action['id']}", json={"status": "done", "reason": "Tested"}).json()
    assert unchanged["completion_type"] == "evidence" and unchanged["evidence_attempt_id"] == 42
    reopened = api.patch(f"/api/actions/{action['id']}", json={"status": "pending"}).json()
    assert reopened["status"] == "pending" and reopened["completed_at"] is None
    assert reopened["completion_type"] is None
    assert reopened["evidence_submission_id"] is None and reopened["evidence_attempt_id"] is None
    assert reopened["reason"] == "Tested"
    done = api.patch(f"/api/actions/{action['id']}", json={"status": "done"}).json()
    assert done["completion_type"] == "self_reported"
    assert done["evidence_submission_id"] is None and done["evidence_attempt_id"] is None


def test_legacy_pending_identity_is_reused_across_reports(api):
    report, newer = _submission(api), _submission(api)
    legacy = database.PlanAction.pending_identity(KEY, report, "practice", "Waves", "Physics", "Practise Waves")
    with database.SessionLocal() as db:
        row = database.PlanAction(student_key=KEY, submission_id=report, title="Practise Waves", chapter="Waves",
                                  subject="Physics", kind="practice", status="pending", pending_key=legacy)
        db.add(row)
        db.commit()
        action_id = row.id
    response = _post(api, title="Practise Waves", chapter="Waves", subject="Physics", submission_id=newer)
    assert response.status_code == 200 and response.json()["id"] == action_id
    assert len(_pending(api)) == 1
    with database.SessionLocal() as db:
        assert db.get(database.PlanAction, action_id).pending_key == action_routes.pending_identity(
            KEY, "practice", "Waves", "Physics", "Practise Waves",
        )
    assert database.PlanAction.pending_identity(KEY, report, "practice", "Waves", "Physics", "Practise Waves") == legacy


def test_pending_and_attempt_unique_columns_migrate_existing_tables(api):
    from sqlalchemy import text

    engine = database.get_engine()
    with engine.begin() as conn:
        conn.execute(text("DROP INDEX ix_plan_actions_pending_key"))
        conn.execute(text("ALTER TABLE plan_actions DROP COLUMN pending_key"))
        conn.execute(text("DROP INDEX ix_test_attempts_token"))
        conn.execute(text("ALTER TABLE test_attempts DROP COLUMN attempt_token"))
        conn.execute(text("INSERT INTO plan_actions (student_key, title, kind, status, created_at) "
                          "VALUES ('NEET-07', 'Review Q4', 'review', 'pending', '2026-12-08 00:00:00')"))
    assert set(database._ensure_columns(engine)) == {"plan_actions.pending_key", "test_attempts.attempt_token"}
    assert database._ensure_columns(engine) == []
    reused = _post(api, title="Review Q4", kind="review")
    assert reused.status_code == 200 and len(_pending(api)) == 1
    with engine.connect() as conn:
        for table, name in [("plan_actions", "ix_plan_actions_pending_key"), ("test_attempts", "ix_test_attempts_token")]:
            indexes = {row[1]: row[2] for row in conn.execute(text(f'PRAGMA index_list("{table}")'))}
            assert indexes[name] == 1
