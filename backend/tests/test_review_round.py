"""Regression checks for upload identity, query scope and PDF eligibility."""
from datetime import timedelta

import pytest
from sqlalchemy import event, select

import database
import hashing
import reports
import result_view
from tests.test_attempt_policy import policy  # noqa: F401
from tests.test_practice_tests import api, bank, student_headers  # noqa: F401
from tests.test_test_sheets import saved, NAME, KEY  # noqa: F401


@pytest.mark.parametrize("field,value", [
    ("student_name", "Someone Else"), ("roll_no", "OTHER-ROLL"),
    ("batch_id", "999"), ("batch_id", "bad"), ("origin", "staff"),
])
@pytest.mark.parametrize("endpoint", ["ordinary", "saved"])
def test_upload_rejects_session_identity_mismatches(saved, png_bytes, field, value, endpoint):
    client, test_id, queued, _drafted = saved
    headers = student_headers(NAME, KEY)
    if endpoint == "ordinary":
        from tests.conftest import add_test_rubric

        data = {"rubric_id": str(add_test_rubric())}
        path = "/api/upload"
    else:
        data, path = {}, f"/api/tests/{test_id}/sheets"
    response = client.post(path, headers=headers, data={**data, field: value},
                           files={"file": ("sheet.png", png_bytes, "image/png")})
    assert response.status_code == 422 and response.json()["code"] == "student_mismatch"
    assert queued == []
    with database.SessionLocal() as db:
        assert db.scalar(select(database.StudentSubmission.id)) is None


def test_saved_upload_derives_identity_without_client_fields(saved, png_bytes):
    client, test_id, _queued, _drafted = saved
    response = client.post(f"/api/tests/{test_id}/sheets", headers=student_headers(NAME, KEY),
                           files={"file": ("sheet.png", png_bytes, "image/png")})
    assert response.status_code == 202, response.text
    row = response.json()
    assert (row["student_name"], row["student_ref"], row["batch_id"], row["origin"]) == (NAME, KEY, 1, "student")


def test_attempt_identity_and_assignment_history_use_the_signed_student_key(policy):
    client, test, assignment, _clock, _headers = policy
    headers = student_headers("Asha", "account-123")
    path = f"/api/tests/{test['id']}/attempts"
    body = {"assignment_id": assignment["id"], "student_name": "Spoofed Name", "roll_no": "OTHER-ROLL",
            "attempt_token": "signed-identity"}
    assert client.post(path + "/start", headers=headers, json=body).status_code == 200
    response = client.post(path, headers=headers, json={**body, "answers": {}})
    assert response.status_code == 200, response.text
    with database.SessionLocal() as db:
        attempt = db.get(database.TestAttempt, response.json()["id"])
        sub = db.get(database.StudentSubmission, attempt.submission_id)
        assert (attempt.student_name, attempt.roll_no, sub.student_ref) == ("Asha", None, "account-123")
    row = client.get("/api/assignments", headers=headers).json()[0]
    assert row["attempt"]["id"] == response.json()["id"] and row["attempts_used"] == 1


def test_linked_retest_checks_action_submission_ownership_before_completion(policy):
    from tests.conftest import add_test_rubric

    client, _test, _assignment, _clock, headers = policy
    test = client.post("/api/tests", json={"origin": "student", "student_key": "asha",
                                         "blueprint": {"Physics": 10}, "seed": 7}).json()
    rubric_id = add_test_rubric()
    with database.SessionLocal() as db:
        peer = database.StudentSubmission(student_name="Ben", student_ref="ben", origin="student",
            original_filename="sheet.pdf", mime_type="application/pdf", batch_id=1, rubric_id=rubric_id)
        db.add(peer)
        db.flush()
        action = database.PlanAction(student_key="asha", submission_id=peer.id, title="Check retention",
                                     kind="practice", status="pending")
        db.add(action)
        db.commit()
        action_id = action.id
    response = client.post(f"/api/tests/{test['id']}/attempts", headers=headers,
        json={"student_name": "Asha", "action_id": action_id,
              "answers": {q["qid"]: ["A"] for q in test["questions"]}})
    assert response.status_code == 422 and response.json()["code"] == "unknown_action"
    with database.SessionLocal() as db:
        action = db.get(database.PlanAction, action_id)
        assert action.status == "pending" and action.evidence_attempt_id is None
        assert db.scalar(select(database.TestAttempt.id)) is None


def test_exclude_seen_filters_legacy_identity_in_sql(policy):
    client, test, _assignment, _clock, _headers = policy
    legacy = client.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha — Rao"}).json()
    with database.SessionLocal() as db:
        db.get(database.StudentSubmission, legacy["submission_id"]).student_ref = None
        db.commit()
    statements = []

    def record(_conn, _cursor, statement, parameters, _context, _many):
        if statement.lstrip().upper().startswith("SELECT") and "test_attempts" in statement:
            statements.append((statement, parameters))

    engine = database.get_engine()
    event.listen(engine, "before_cursor_execute", record)
    try:
        response = client.post("/api/tests", json={"origin": "student", "student_key": hashing.student_ref_for("Asha — Rao"),
                               "blueprint": {"Physics": 10}, "seed": 19, "exclude_seen": True})
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert response.status_code == 200, response.text
    assert not {q["qid"] for q in test["questions"]} & {q["qid"] for q in response.json()["questions"]}
    legacy_queries = [(sql, params) for sql, params in statements if "student_ref_for(" in sql]
    assert len(legacy_queries) == 1 and "asha-rao" in legacy_queries[0][1]
    assert legacy_queries[0][0].split("FROM", 1)[0].strip() == "SELECT test_attempts.test_id"


@pytest.mark.parametrize("endpoint", ["/api/tests?origin=staff", "assignments"])
@pytest.mark.parametrize("direct", [False, True])
def test_assignment_statistics_use_a_fixed_number_of_scoped_reads(policy, endpoint, direct):
    client, test, assignment, _clock, _headers = policy
    with database.SessionLocal() as db:
        for index in range(6):
            batch = database.Batch(name=f"Batch {index}", exam_type="NEET", institution_id=1)
            db.add(batch)
            db.flush()
            db.add(database.TestAssignment(test_id=test["id"], batch_id=batch.id, due_date="2026-12-20"))
        unrelated = database.PracticeTest(title="Private practice", kind="practice", blueprint={"Physics": 1},
                                         seed=1, qids=[], origin="student", student_key="ben")
        db.add(unrelated)
        db.flush()
        db.add(database.TestAssignment(test_id=unrelated.id, batch_id=1, due_date="2026-12-20"))
        if direct:
            named = database.TestAssignment(test_id=test["id"], batch_id=None, due_date="2026-12-20")
            db.add(named)
            db.flush()
            db.add(database.TestAssignmentRecipient(assignment_id=named.id, email="asha@example.com"))
        db.commit()
    statements = []

    def record(_conn, _cursor, statement, _parameters, _context, _many):
        if statement.lstrip().upper().startswith("SELECT"):
            statements.append(statement)

    engine = database.get_engine()
    event.listen(engine, "before_cursor_execute", record)
    try:
        path = endpoint if endpoint.startswith("/") else f"/api/tests/{test['id']}/assignments"
        response = client.get(path)
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert response.status_code == 200, response.text
    rows = response.json()[0]["assignments"] if endpoint.startswith("/") else response.json()
    assert len(rows) == 7 + int(direct) and all(row["test_id"] == test["id"] for row in rows)
    assert any(row["id"] == assignment["id"] for row in rows)
    assert len(statements) == 6 + int(direct), statements  # +1: the batch rosters (one scoped read)
    if direct:
        assert next(row for row in rows if row["target"] == "students")["student_emails"] == ["asha@example.com"]
    # The same scoped reads also carry identities for eligible/not-started tracking.
    assert not any("GROUP BY" in sql for sql in statements)
    assert not any("test_attempts.answers" in sql for sql in statements)


def test_pdf_trends_exclude_partial_voice_and_noncomparable_history(client, upload, fake_ai):
    sub = upload().json()
    with database.SessionLocal() as db:
        out = result_view.build_result(db, db.get(database.StudentSubmission, sub["id"]))
    current = out.history[-1]
    earlier = current.model_copy(update={"submission_id": 99, "date": current.date - timedelta(days=1), "current": False})
    partial = current.model_copy(update={"submission_id": 100, "outcome_counts": out.outcome_counts.model_copy(
        update={"attempted": 1, "total_questions": 5, "bonus": 0})})
    voice = current.model_copy(update={"submission_id": 101, "input_kind": "voice"})
    different = current.model_copy(update={"submission_id": 102, "total_marks": out.total_marks + 10})
    subject = current.model_copy(update={"submission_id": 103, "subjects": ["Other Subject"]})
    out = out.model_copy(update={"history": [current, partial, voice, different, subject, earlier]})
    assert [h.submission_id for h in reports._trend_tests(out)] == [99, sub["id"]]
    assert reports._trend_tests(out.model_copy(update={"outcome_counts": partial.outcome_counts})) == []


def test_cohort_pdf_summaries_name_incomplete_exclusions(client, upload, fake_ai):
    import cohort

    sub = upload().json()
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, sub["id"])
        questions = [dict(q) for q in row.result.question_evaluations]
        for q in questions[1:]:
            q.update(student_answer="", estimated_marks=0, outcome="BLANK", result_kind="blank")
        row.result.question_evaluations = questions
        db.commit()
        out = cohort.build_cohort(db, per_student=True)
    assert out.excluded.incomplete == [sub["student_name"]]
    assert sub["student_name"] in reports.denominator_line(out)
    assert f"incomplete attempts: {sub['student_name']}" in reports._page_excluded(out)
