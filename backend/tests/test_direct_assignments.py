"""Direct recipients, assignment policy and the one-time legacy table rebuild."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import sqlite3
from types import SimpleNamespace
from urllib.parse import quote

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

import database
from tests.test_attempt_policy import error
from tests.test_contract import check_interface
from tests.test_practice_tests import api, approve, bank, start, student_headers  # noqa: F401


def email_headers(email, **kw):
    return {**student_headers(**kw), "X-3iLens-Student-Email": quote(email)}


def assign(client, test_id, emails, **rules):
    return client.post(f"/api/tests/{test_id}/assignments", json={
        "student_emails": emails, "due_date": "2026-12-20", **rules,
    })


@pytest.fixture
def direct(api, monkeypatch):
    import practice_tests

    clock = [datetime(2026, 12, 9, 9, tzinfo=timezone.utc)]
    monkeypatch.setattr(practice_tests, "now", lambda: clock[0])
    response = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 10}, "seed": 7})
    assert response.status_code == 200, response.text
    test = response.json()
    approve(api, test["id"])
    response = assign(api, test["id"], ["asha@x.com"], duration_min=5)
    assert response.status_code == 200, response.text
    return api, test, response.json(), clock, email_headers("ASHA@x.com")


def submit(direct, token="one", headers=None):
    client, test, assignment, _clock, own_headers = direct
    return client.post(f"/api/tests/{test['id']}/attempts?include_key=true", headers=headers or own_headers, json={
        "assignment_id": assignment["id"], "attempt_token": token, "student_name": "Asha",
        "answers": {q["qid"]: test["answer_key"][q["qid"]] for q in test["questions"]},
    })


def test_assign_to_student_emails_normalises_and_dedupes(api):
    client = api
    test = client.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    approve(client, test["id"])
    response = assign(client, test["id"], [" Asha@X.com", "asha@x.com", "ben@y.in"])
    assert response.status_code == 200, response.text
    row = response.json()
    check_interface(row, "AssignmentOut")
    assert (row["target"], row["batch_id"], row["batch_name"], row["student_emails"]) == (
        "students", None, None, ["asha@x.com", "ben@y.in"],
    )
    batch = client.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"})
    assert batch.status_code == 200, batch.text
    assert batch.json()["target"] == "batch" and batch.json()["student_emails"] == []
    rows = client.get(f"/api/tests/{test['id']}/assignments").json()
    assert rows == [row, batch.json()]
    assert client.get("/api/tests?origin=staff").json()[0]["assignments"] == rows
    assert row["eligible"] == 2 and row["not_started"] == ["asha@x.com", "ben@y.in"]
    assert batch.json()["eligible"] == 0 and batch.json()["not_started"] == []


def test_not_started_matches_email_to_the_signed_student_key(direct):
    client, test, assignment, _clock, _headers = direct
    patch = client.patch(f"/api/tests/{test['id']}/assignments/{assignment['id']}",
                         json={"student_emails": ["asha@x.com", "ben@y.in"]})
    assert patch.status_code == 200 and patch.json()["eligible"] == 2
    headers = email_headers("asha@x.com", key="account-123")
    start(client, test["id"], assignment["id"], "account-start", headers)
    rows = client.get(f"/api/tests/{test['id']}/assignments").json()
    assert rows[0]["eligible"] == 2 and rows[0]["not_started"] == ["ben@y.in"]
    public = client.get("/api/tests?origin=staff", headers=headers).json()[0]["assignments"][0]
    assert public["not_started"] == [] and public["student_emails"] == []


def test_batch_eligible_roster_dedupes_and_excludes_attempts_and_any_sheet(api):
    from tests.test_owner import add_sheet

    test = api.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    approve(api, test["id"])
    with database.SessionLocal() as db:
        batch = db.get(database.Batch, 1)
        batch_name = batch.name
        for name in ("Asha", "Asha", "Ben", "Paper", "Legacy"):
            add_sheet(db, batch_name=batch.name, student=name, pct=60)
        add_sheet(db, batch_name=batch_name, student="Ungraded", pct=0,
                  status=database.SubmissionStatus.PENDING)
        private = add_sheet(db, batch_name=batch.name, student="Private", pct=70)
        private.origin, private.shared_with_institute = "student", False
        db.commit()
    response = api.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"})
    assert response.status_code == 200, response.text
    row = response.json()
    assert row["eligible"] == 4 and row["not_started"] == ["Asha", "Ben", "Legacy", "Paper"]
    start(api, test["id"], row["id"], "asha-start", student_headers())
    with database.SessionLocal() as db:
        paper = add_sheet(db, batch_name=batch_name, student="Paper", pct=0,
                          status=database.SubmissionStatus.PENDING)
        paper.assignment_id = row["id"]
        db.add(database.TestAttempt(test_id=test["id"], assignment_id=row["id"], student_name="Legacy",
                                    answers={}, score=0, max_score=4, correct=0, wrong=0, blank=1, per_section={}))
        db.commit()
    after = api.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert after["eligible"] == 4 and after["not_started"] == ["Ben"]
    assert after["started"] == after["submitted"] == 1 and after["printed_sheets"] == 0


def test_assignment_accepts_one_hundred_recipients_and_a_160_character_email(direct):
    client, test, _assignment, _clock, _headers = direct
    emails = ["a" * 154 + "@x.com", *[f"student{i}@x.com" for i in range(99)]]
    response = assign(client, test["id"], emails)
    assert response.status_code == 200, response.text
    assert response.json()["student_emails"] == emails
    assert response.json()["eligible"] == 100 and len(response.json()["not_started"]) == 50
    assert response.json()["not_started"] == sorted(emails, key=str.casefold)[:50]


@pytest.mark.parametrize("target", [
    {}, {"batch_id": 1, "student_emails": ["a@x.com"]}, {"student_emails": []},
    {"student_emails": ["not-an-email"]}, {"student_emails": ["bad@"]},
    {"student_emails": [f"student{i}@x.com" for i in range(101)]},
    {"student_emails": ["a" * 155 + "@x.com"]}, {"student_emails": "a@x.com"},
    {"student_emails": [None]},
])
def test_assignment_needs_exactly_one_target(direct, target):
    client, test, _assignment, _clock, _headers = direct
    error(client.post(f"/api/tests/{test['id']}/assignments", json={"due_date": "2026-12-20", **target}),
          422, "invalid_request")
    assert len(client.get(f"/api/tests/{test['id']}/assignments").json()) == 1


def test_a_draft_cannot_be_assigned_to_students(api):
    test = api.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    error(assign(api, test["id"], ["not-yet-signed-up@example.com"]), 409, "test_not_approved")


def test_batch_and_student_lists_coexist_but_an_email_is_listed_once_per_test(direct):
    client, test, assignment, _clock, _headers = direct
    batch_body = {"batch_id": 1, "due_date": "2026-12-20"}
    assert client.post(f"/api/tests/{test['id']}/assignments", json=batch_body).status_code == 200
    assert assign(client, test["id"], ["ben@y.in"]).status_code == 200
    response = assign(client, test["id"], ["ASHA@x.com", "new@example.com"])
    error(response, 409, "already_assigned_students")
    assert "asha@x.com already has" in response.json()["detail"]
    assert len(client.get(f"/api/tests/{test['id']}/assignments").json()) == 3
    response = assign(client, test["id"], ["asha@x.com", "ben@y.in"])
    error(response, 409, "already_assigned_students")
    assert "asha@x.com, ben@y.in already have" in response.json()["detail"]
    other = client.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    approve(client, other["id"])
    assert assign(client, other["id"], assignment["student_emails"]).status_code == 200
    error(client.post(f"/api/tests/{test['id']}/assignments", json=batch_body), 409, "already_assigned")


@pytest.mark.parametrize("visibility", ["immediate", "after_release"])
def test_a_named_student_sees_and_takes_the_direct_assignment(direct, visibility):
    client, test, assignment, _clock, headers = direct
    patch = client.patch(f"/api/tests/{test['id']}/assignments/{assignment['id']}",
                         json={"result_visibility": visibility})
    assert patch.status_code == 200, patch.text
    rows = client.get("/api/assignments", headers=headers).json()
    assert len(rows) == 1
    check_interface(rows[0], "AssignedTest")
    assert rows[0]["target"] == "students" and rows[0]["batch_id"] is None
    assert "student_emails" not in rows[0]
    assert client.get(f"/api/tests/{test['id']}", headers=headers).status_code == 200
    error(client.get(f"/api/tests/{test['id']}/paper.pdf", headers=headers), 403, "paper_online_only")
    start(client, test["id"], assignment["id"], "one", headers)
    saved = client.put(f"/api/tests/{test['id']}/attempts/one", headers=headers,
                       json={"answers": {test["questions"][0]["qid"]: ["A"]}})
    assert saved.status_code == 200, saved.text
    assert start(client, test["id"], assignment["id"], "second-device", headers)["attempt_token"] == "one"
    response = submit(direct)
    assert response.status_code == 200, response.text
    out = response.json()
    assert out["result_withheld"] is (visibility == "after_release")
    assert out["score"] == (0 if visibility == "after_release" else 40)
    sid = out["submission_id"]
    with database.SessionLocal() as db:
        sheet = db.get(database.StudentSubmission, sid)
        assert (sheet.batch_id, sheet.assignment_id, sheet.origin) == (1, assignment["id"], "assignment")
    row = client.get("/api/assignments", headers=headers).json()[0]
    assert row["attempts_used"] == 1 and row["access"] == "submitted"
    assert row["attempt"]["result_withheld"] is (visibility == "after_release")
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers,
                      json={"assignment_id": assignment["id"], "attempt_token": "two"}), 409, "no_attempts_left")
    assert client.get(f"/api/tests/{test['id']}/paper.pdf", headers=headers).status_code == 200
    if visibility == "after_release":
        assert client.get(f"/api/me/results/{sid}", headers=headers).status_code == 202
        release = client.post(f"/api/results/{sid}/release", json={"reviewer_name": "Teacher"})
        assert release.status_code == 200, release.text
        assert client.get(f"/api/me/results/{sid}", headers=headers).status_code == 200
        assert client.get("/api/assignments", headers=headers).json()[0]["attempt"]["score"] == 40


@pytest.mark.parametrize("headers", [student_headers, lambda: email_headers("other@example.com")])
def test_direct_assignments_reach_only_their_emails(direct, headers):
    client, test, assignment, _clock, _headers = direct
    headers = headers()
    assert client.get("/api/assignments", headers=headers).json() == []
    for suffix in ("", "/paper.pdf", "/attempts/active"):
        error(client.get(f"/api/tests/{test['id']}{suffix}", headers=headers), 404, "unknown_test")
    for suffix in ("/start", ""):
        response = client.post(f"/api/tests/{test['id']}/attempts{suffix}", headers=headers,
                               json={"assignment_id": assignment["id"], "attempt_token": "one", "student_name": "Asha"})
        error(response, 403, "not_eligible")
        assert "named students" in response.json()["detail"]


def test_a_named_student_from_another_batch_files_the_sheet_in_their_batch(direct):
    client, test, assignment, _clock, _headers = direct
    with database.SessionLocal() as db:
        batch = database.Batch(name="NEET-B", exam_type="NEET", institution_id=1)
        db.add(batch)
        db.commit()
        batch_id = batch.id
    headers = email_headers("asha@x.com", batch_id=batch_id)
    assert client.get("/api/assignments?batch_id=99&student_key=someone", headers=headers).json()[0]["assignment_id"] == assignment["id"]
    start(client, test["id"], assignment["id"], "one", headers)
    response = submit(direct, headers=headers)
    assert response.status_code == 200, response.text
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, response.json()["submission_id"]).batch_id == batch_id


def test_email_only_viewer_without_batch(direct):
    client, test, assignment, _clock, headers = direct
    client.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"})
    headers.pop("X-3iLens-Student-Batch")
    assert [row["assignment_id"] for row in client.get("/api/assignments", headers=headers).json()] == [assignment["id"]]
    assert client.get(f"/api/tests/{test['id']}", headers=headers).status_code == 200
    headers.pop("X-3iLens-Student-Email")
    assert client.get("/api/assignments?batch_id=1", headers=headers).json() == []


def test_patch_replaces_the_student_list_and_preserves_history(direct):
    client, test, assignment, _clock, headers = direct
    start(client, test["id"], assignment["id"], "one", headers)
    response = submit(direct)
    assert response.status_code == 200, response.text
    sid = response.json()["submission_id"]
    released = client.post(f"/api/results/{sid}/release", json={"reviewer_name": "Teacher"})
    assert released.status_code == 200, released.text
    path = f"/api/tests/{test['id']}/assignments/{assignment['id']}"
    patch = client.patch(path, json={"student_emails": [" BEN@y.in ", "ben@y.in"], "max_attempts": 2})
    assert patch.status_code == 200, patch.text
    assert patch.json()["student_emails"] == ["ben@y.in"] and patch.json()["max_attempts"] == 2
    assert client.patch(path, json={"due_date": "2026-12-21", "duration_min": None}).json()["duration_min"] is None
    assert client.get("/api/assignments", headers=headers).json() == []
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers,
                      json={"assignment_id": assignment["id"], "attempt_token": "two"}), 403, "not_eligible")
    history = client.get("/api/me/history", headers=headers)
    assert history.status_code == 200, history.text
    assert sid in [row["submission_id"] for row in history.json()]
    assert assign(client, test["id"], ["other@example.com"]).status_code == 200
    error(client.patch(path, json={"student_emails": ["other@example.com"], "max_attempts": 3}),
          409, "already_assigned_students")
    for emails in (None, [], ["bad@"], ["a@x.com"] * 101):
        error(client.patch(path, json={"student_emails": emails}), 422, "invalid_request")
    current = next(row for row in client.get(f"/api/tests/{test['id']}/assignments").json() if row["id"] == assignment["id"])
    assert current["student_emails"] == ["ben@y.in"] and current["max_attempts"] == 2
    batch = client.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"}).json()
    error(client.patch(f"/api/tests/{test['id']}/assignments/{batch['id']}",
                       json={"student_emails": ["new@example.com"]}), 422, "invalid_request")


def test_patching_keeps_existing_recipient_order_and_appends_new_emails(direct):
    client, test, assignment, _clock, _headers = direct
    path = f"/api/tests/{test['id']}/assignments/{assignment['id']}"
    assert client.patch(path, json={"student_emails": ["asha@x.com", "ben@y.in"]}).status_code == 200
    response = client.patch(path, json={"student_emails": ["ben@y.in", "new@example.com", "asha@x.com"]})
    assert response.json()["student_emails"] == ["asha@x.com", "ben@y.in", "new@example.com"]


@pytest.mark.parametrize("email", ["not-an-email", "", "bad%FF@x.com", "a" * 155 + "@x.com"])
def test_invalid_viewer_email_header(direct, email):
    client, _test, _assignment, _clock, headers = direct
    headers["X-3iLens-Student-Email"] = quote(email) if email != "bad%FF@x.com" else email
    error(client.get("/api/assignments", headers=headers), 422, "invalid_viewer")


def test_unicode_viewer_email_and_absent_header(direct):
    client, test, _assignment, _clock, _headers = direct
    response = assign(client, test["id"], [" Étudiante@Example.com "])
    assert response.status_code == 200, response.text
    rows = client.get("/api/assignments", headers=email_headers("ÉTUDIANTE@example.com")).json()
    assert [row["assignment_id"] for row in rows] == [response.json()["id"]]
    assert client.get("/api/assignments", headers=student_headers()).json() == []


def test_student_reads_of_tests_hide_recipient_emails(direct):
    client, test, assignment, _clock, headers = direct
    with database.SessionLocal() as db:
        row = db.get(database.PracticeTest, test["id"])
        row.origin, row.student_key = "student", "asha"
        db.commit()
    response = client.get("/api/tests?origin=student&student_key=asha", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()[0]["assignments"][0]["id"] == assignment["id"]
    assert response.json()[0]["assignments"][0]["student_emails"] == []
    assert client.get("/api/tests?origin=student&student_key=asha").json()[0]["assignments"][0]["student_emails"] == ["asha@x.com"]


def test_direct_assignment_due_offline_and_expired_attempt_policy(direct):
    client, test, assignment, clock, headers = direct
    start(client, test["id"], assignment["id"], "expired", headers)
    clock[0] += timedelta(minutes=8)
    row = client.get("/api/assignments", headers=headers).json()[0]
    assert (row["access"], row["attempts_used"]) == ("no_attempts_left", 1)
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers,
                      json={"assignment_id": assignment["id"], "attempt_token": "two"}), 409, "no_attempts_left")
    path = f"/api/tests/{test['id']}/assignments/{assignment['id']}"
    client.patch(path, json={"max_attempts": 2})
    clock[0] = datetime(2026, 12, 21, tzinfo=timezone.utc)
    assert client.get("/api/assignments", headers=headers).json()[0]["access"] == "past_due"
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers,
                      json={"assignment_id": assignment["id"], "attempt_token": "two"}), 409, "past_due")
    offline = assign(client, test["id"], ["offline@example.com"], delivery_mode="offline").json()
    offline_headers = email_headers("offline@example.com")
    assert client.get("/api/assignments", headers=offline_headers).json()[0]["access"] == "offline"
    assert client.get(f"/api/tests/{test['id']}/paper.pdf", headers=offline_headers).status_code == 200
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=offline_headers,
                      json={"assignment_id": offline["id"], "attempt_token": "one"}), 409, "offline_assignment")


@pytest.fixture
def old_assignments(isolated_env):
    engine = database.get_engine()
    database.Base.metadata.create_all(engine)
    with database.SessionLocal() as db:
        institute = database.Institution(name="Legacy institute")
        db.add(institute)
        db.flush()
        batches = [database.Batch(name=name, exam_type="NEET", institution_id=institute.id) for name in ("NEET-A", "NEET-B")]
        test = database.PracticeTest(title="Legacy test", kind="practice", blueprint={}, seed=1, qids=[])
        db.add_all([*batches, test])
        db.commit()
        test_id, batch_ids = test.id, [batch.id for batch in batches]
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP TABLE test_assignments")
        conn.exec_driver_sql("""CREATE TABLE test_assignments (
            id INTEGER NOT NULL PRIMARY KEY,
            test_id INTEGER NOT NULL REFERENCES practice_tests(id),
            batch_id INTEGER NOT NULL REFERENCES batches(id),
            due_date VARCHAR(10) NOT NULL, created_at DATETIME NOT NULL,
            delivery_mode VARCHAR(16), max_attempts INTEGER, duration_min INTEGER,
            result_visibility VARCHAR(16), UNIQUE (test_id, batch_id)
        )""")
        for assignment_id, batch_id, mode, maximum, minutes, visibility in (
            (1, batch_ids[0], "offline", 3, 45, "immediate"), (7, batch_ids[1], None, None, None, None),
        ):
            conn.exec_driver_sql("INSERT INTO test_assignments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (assignment_id, test_id, batch_id, "2026-12-20", "2026-12-01 09:00:00.000000", mode, maximum, minutes, visibility))
        conn.exec_driver_sql("CREATE INDEX ix_test_assignments_test_id ON test_assignments (test_id)")
    with database.SessionLocal() as db:
        db.add(database.TestAttempt(test_id=test_id, assignment_id=1, student_name="Asha", answers={},
               score=0, max_score=4, correct=0, wrong=0, blank=1, per_section={}))
        db.add(database.TestAssignmentRecipient(assignment_id=7, email="legacy@example.com"))
        db.commit()
    return engine, test_id, batch_ids


def test_a_not_null_assignment_batch_is_rebuilt_once(old_assignments, monkeypatch):
    engine, test_id, batch_ids = old_assignments
    with engine.connect() as conn:
        before = conn.exec_driver_sql("SELECT * FROM test_assignments ORDER BY id").all()
        assert next(row for row in conn.exec_driver_sql("PRAGMA table_info(test_assignments)") if row[1] == "batch_id")[3] == 1
    outcomes = []
    migrate = database._allow_direct_assignments

    def tracked(engine):
        outcomes.append(migrate(engine))
        return outcomes[-1]

    monkeypatch.setattr(database, "_allow_direct_assignments", tracked)
    database.init_db()
    with engine.connect() as conn:
        assert next(row for row in conn.exec_driver_sql("PRAGMA table_info(test_assignments)") if row[1] == "batch_id")[3] == 0
        assert conn.exec_driver_sql("SELECT * FROM test_assignments ORDER BY id").all() == before
        assert conn.exec_driver_sql("SELECT a.assignment_id FROM test_attempts a JOIN test_assignments t ON t.id = a.assignment_id").all() == [(1,)]
        assert conn.exec_driver_sql("SELECT assignment_id, email FROM test_assignment_recipients").all() == [(7, "legacy@example.com")]
        assert "ix_test_assignments_test_id" in {row[1] for row in conn.exec_driver_sql("PRAGMA index_list(test_assignments)")}
        for table in ("test_attempts", "test_assignment_recipients"):
            assert "test_assignments" in {row[2] for row in conn.exec_driver_sql(f"PRAGMA foreign_key_list({table})")}
        assert conn.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    with database.SessionLocal() as db:
        assert db.connection().exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        db.add(database.TestAssignment(test_id=test_id, batch_id=batch_ids[0], due_date="2026-12-21"))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
        db.add_all(database.TestAssignment(test_id=test_id, batch_id=None, due_date="2026-12-22") for _ in range(2))
        db.commit()
        assert len(list(db.scalars(select(database.TestAssignment)))) == 4
    database.init_db()
    assert outcomes == [True, False]


def test_assignment_migration_skips_missing_nullable_and_non_sqlite_tables():
    engine = database.get_engine()
    assert database._allow_direct_assignments(engine) is False
    database.Base.metadata.create_all(engine)
    assert database._allow_direct_assignments(engine) is False
    assert database._allow_direct_assignments(SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))) is False


@pytest.mark.parametrize("failure", ["copy", "count"])
def test_assignment_rebuild_rolls_back_on_failure(old_assignments, monkeypatch, failure):
    engine, _test_id, _batch_ids = old_assignments
    ddl = str(database.CreateTable(database.TestAssignment.__table__).compile(dialect=engine.dialect))
    if failure == "copy":
        broken = ddl.replace("due_date VARCHAR(10) NOT NULL", "due_date VARCHAR(10) NOT NULL CHECK (length(due_date) = 0)")
    else:
        broken = ddl + "; CREATE TRIGGER skip_assignment BEFORE INSERT ON test_assignments_rebuild " \
            "WHEN NEW.id = 7 BEGIN SELECT RAISE(IGNORE); END"
    assert broken != ddl
    monkeypatch.setattr(database, "CreateTable", lambda table: SimpleNamespace(compile=lambda dialect: broken))
    with pytest.raises(sqlite3.IntegrityError if failure == "copy" else RuntimeError):
        database._allow_direct_assignments(engine)
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT count(*) FROM test_assignments").scalar() == 2
        assert conn.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert next(row for row in conn.exec_driver_sql("PRAGMA table_info(test_assignments)") if row[1] == "batch_id")[3] == 1
        assert conn.exec_driver_sql("SELECT name FROM sqlite_master WHERE name IN ('test_assignments_rebuild', 'skip_assignment')").all() == []
