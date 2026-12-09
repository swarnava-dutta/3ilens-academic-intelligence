"""Assignment eligibility, timed sessions, saved answers and submission evidence."""
from datetime import datetime, timedelta, timezone

import pytest

from tests.test_practice_tests import api, approve, bank, start, student_headers  # noqa: F401
from tests.test_contract import check_interface


@pytest.fixture
def policy(api, monkeypatch):
    import pipeline
    import practice_tests

    clock = [datetime(2026, 12, 9, 9, tzinfo=timezone.utc)]
    monkeypatch.setattr(practice_tests, "now", lambda: clock[0])
    monkeypatch.setattr(pipeline, "process_submission", lambda *args, **kwargs: None)
    test = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 10}, "seed": 7}).json()
    approve(api, test["id"])
    assignment = api.post(f"/api/tests/{test['id']}/assignments", json={
        "batch_id": 1, "due_date": "2026-12-20", "duration_min": 5, "max_attempts": 2,
    }).json()
    return api, test, assignment, clock, student_headers()


def error(response, status, code):
    assert (response.status_code, response.json().get("code")) == (status, code), response.text


def own_practice(policy):
    client, _test, assignment, clock, headers = policy
    test = client.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 10}, "seed": 7,
        "origin": "student", "student_key": "asha"}).json()
    return client, test, assignment, clock, headers


def submit(policy, token="device-one", **changes):
    client, test, assignment, _clock, headers = policy
    return client.post(f"/api/tests/{test['id']}/attempts?include_key=true", headers=headers, json={
        "student_name": "Browser name", "assignment_id": assignment["id"], "attempt_token": token,
        **changes,
    })


def test_assignments_require_a_student_and_matching_batch(policy):
    client, test, assignment, _clock, headers = policy
    path = f"/api/tests/{test['id']}/attempts"
    body = {"assignment_id": assignment["id"], "attempt_token": "one", "student_name": "Asha"}
    for suffix in ("/start", ""):
        error(client.post(path + suffix, json=body), 403, "students_only")
        response = client.post(path + suffix, headers=student_headers(batch_id=99), json=body)
        error(response, 403, "not_eligible")
        assert "NEET-A" in response.json()["detail"] and "99" in response.json()["detail"]
        error(client.post(path + suffix, headers=headers, json={**body, "assignment_id": 999}), 422, "unknown_assignment")
    other = client.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    error(client.post(f"/api/tests/{other['id']}/attempts/start", headers=headers, json=body), 422, "unknown_assignment")
    error(submit(policy, "never-started"), 409, "not_started")


def test_resume_on_another_device_restores_answers_and_server_timer(policy):
    client, test, assignment, clock, headers = policy
    session = start(client, test["id"], assignment["id"], "device-one", headers)
    assert datetime.fromisoformat(session["started_at"].replace("Z", "+00:00")) == clock[0]
    answers = {test["questions"][0]["qid"]: [" b "]}
    path = f"/api/tests/{test['id']}/attempts"
    saved = client.put(path + "/device-one", headers=headers, json={"answers": answers})
    assert saved.status_code == 200, saved.text
    check_interface(saved.json(), "AttemptSave")
    clock[0] += timedelta(minutes=1)
    resumed = start(client, test["id"], assignment["id"], "device-two", headers)
    assert resumed["attempt_token"] == "device-one"
    assert resumed["started_at"] == session["started_at"] and resumed["deadline_at"] == session["deadline_at"]
    assert resumed["answers"] == {test["questions"][0]["qid"]: ["B"]}
    row = client.get("/api/assignments", params={"student_key": "asha"}).json()[0]
    check_interface(row, "AssignedTest")
    assert (row["access"], row["attempts_used"], row["duration_min"]) == ("in_progress", 0, 5)
    assert row["deadline_at"] == session["deadline_at"]
    counts = client.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert (counts["started"], counts["submitted"], counts["expired"]) == (1, 0, 0)


def test_saving_and_submitting_another_students_session_is_rejected(policy):
    client, test, assignment, _clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    path = f"/api/tests/{test['id']}/attempts"
    other = student_headers("Ben", "ben")
    error(client.put(path + "/device-one", headers=other, json={"answers": {}}), 403, "not_your_attempt")
    error(client.put(path + "/device-one", json={"answers": {}}), 403, "students_only")
    error(client.post(path, headers=other, json={"student_name": "Ben", "assignment_id": assignment["id"],
                                               "attempt_token": "device-one"}), 409, "not_started")
    error(submit(policy, assignment_id=None), 409, "not_started")
    error(client.put(path + "/missing", headers=headers, json={"answers": {}}), 409, "not_started")
    error(client.put(path + "/device-one", headers=headers, json={"answers": {"missing": ["A"]}}), 422, "invalid_request")


@pytest.mark.parametrize("endpoint", ["save", "submit"])
def test_deadline_grace_expiration_and_attempt_count(policy, endpoint):
    client, test, assignment, clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    clock[0] += timedelta(minutes=7, seconds=1)
    response = client.put(f"/api/tests/{test['id']}/attempts/device-one", headers=headers, json={"answers": {}}) \
        if endpoint == "save" else submit(policy)
    error(response, 409, "attempt_expired")
    counts = client.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert (counts["started"], counts["expired"]) == (0, 1)
    session = start(client, test["id"], assignment["id"], "second", headers)
    assert session["attempts_used"] == 1
    clock[0] += timedelta(minutes=7, seconds=1)
    row = client.get("/api/assignments", params={"student_key": "asha"}).json()[0]
    assert (row["access"], row["attempts_used"], row["deadline_at"]) == ("no_attempts_left", 2, None)
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers, json={
        "assignment_id": assignment["id"], "attempt_token": "third"}), 409, "no_attempts_left")


def test_submission_within_grace_locks_answers_and_is_idempotent(policy):
    import database

    client, test, assignment, clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    clock[0] += timedelta(minutes=7)
    answers = {q["qid"]: test["answer_key"][q["qid"]][:1] for q in test["questions"]}
    first = submit(policy, answers=answers, started_at="1900-01-01T00:00:00Z")
    assert first.status_code == 200, first.text
    out = first.json()
    assert out["result_withheld"] and out["score"] == out["max_score"] == 0
    assert out["per_section"] == out["answer_key"] == out["solutions"] == {}
    assert not out["partial_attempt"]
    clock[0] += timedelta(days=30)
    assert submit(policy, answers={}).json() == out
    error(client.put(f"/api/tests/{test['id']}/attempts/device-one", headers=headers, json={"answers": {}}), 409, "past_due")
    with database.SessionLocal() as db:
        attempt = db.get(database.TestAttempt, out["id"])
        session = db.get(database.TestAttemptSession, attempt.session_id)
        sheet = db.get(database.StudentSubmission, attempt.submission_id)
        assert attempt.score == 40 and attempt.answers == session.answers == answers
        assert session.status == "submitted" and session.attempt_id == attempt.id
        assert attempt.student_name == "Asha" and attempt.started_at == session.started_at
        assert (sheet.origin, sheet.test_id, sheet.assignment_id, sheet.batch_id) == ("assignment", test["id"], assignment["id"], 1)


def test_max_attempts_two_and_withheld_assignment_summary(policy):
    client, test, assignment, _clock, headers = policy
    for token in ("one", "two"):
        start(client, test["id"], assignment["id"], token, headers)
        assert submit(policy, token).status_code == 200
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers, json={
        "assignment_id": assignment["id"], "attempt_token": "three"}), 409, "no_attempts_left")
    row = client.get("/api/assignments", params={"student_key": "asha"}).json()[0]
    assert (row["access"], row["attempts_used"]) == ("submitted", 2)
    assert row["attempt"]["result_withheld"] and row["attempt"]["partial_attempt"]
    assert row["attempt"]["score"] == row["attempt"]["max_score"] == 0
    counts = client.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert (counts["started"], counts["submitted"], counts["expired"], counts["printed_sheets"]) == (0, 2, 0, 0)


def test_legacy_attempts_consume_the_policy_and_printed_sheets_are_counted(policy):
    import database

    client, test, assignment, _clock, headers = policy
    for _ in range(2):
        out = client.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha"}).json()
        with database.SessionLocal() as db:
            db.get(database.TestAttempt, out["id"]).assignment_id = assignment["id"]
            db.get(database.StudentSubmission, out["submission_id"]).assignment_id = assignment["id"]
            db.get(database.StudentSubmission, out["submission_id"]).status = "COMPLETED"
            db.commit()
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers, json={
        "assignment_id": assignment["id"], "attempt_token": "new"}), 409, "no_attempts_left")
    counts = client.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert (counts["submitted"], counts["printed_sheets"]) == (2, 2)


def test_printed_sheet_count_excludes_pending_and_failed_uploads(policy):
    import database
    import practice_tests

    client, test, assignment, _clock, _headers = policy
    with database.SessionLocal() as db:
        saved_test = db.get(database.PracticeTest, test["id"])
        rubric = practice_tests._rubric(db, saved_test, practice_tests.questions(db, saved_test))
        for status, origin in (("COMPLETED", "staff"), ("PENDING", "staff"), ("FAILED", "staff"),
                               ("COMPLETED", "assignment")):
            db.add(database.StudentSubmission(student_name="Asha", rubric_id=rubric.id, original_filename="sheet.pdf",
                file_path="sheet.pdf", mime_type="application/pdf", status=status, origin=origin, test_id=test["id"],
                assignment_id=assignment["id"], batch_id=1))
        db.commit()
    counts = client.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert counts["printed_sheets"] == 1


def test_own_practice_restores_active_attempt_on_another_browser(policy):
    client, test, _assignment, clock, headers = own_practice(policy)
    original = start(client, test["id"], None, "own-first-browser", headers)
    path = f"/api/tests/{test['id']}/attempts"
    answers = {test["questions"][0]["qid"]: ["B"]}
    assert client.put(path + "/own-first-browser", headers=headers, json={"answers": answers}).status_code == 200
    clock[0] += timedelta(minutes=1)
    restored = start(client, test["id"], None, "own-second-browser", headers)
    assert restored["attempt_token"] == original["attempt_token"]
    assert restored["started_at"] == original["started_at"]
    assert restored["deadline_at"] == original["deadline_at"]
    assert restored["answers"] == answers
    error(client.post(path + "/start", headers=student_headers("Ben", "ben"),
        json={"attempt_token": "other-student"}), 403, "not_your_test")


def test_student_attempt_returns_key_without_worked_solutions(policy):
    client, test, _assignment, _clock, headers = own_practice(policy)
    assert test["solutions"], "The fixture must have solutions to exercise their removal."
    path = f"/api/tests/{test['id']}/attempts?include_key=true"
    body = {"student_name": "Asha", "answers": {q["qid"]: ["A"] for q in test["questions"]}}
    for query in ("", "&include_solutions=true"):
        response = client.post(path + query, headers=headers, json=body)
        assert response.status_code == 200, response.text
        assert response.json()["answer_key"] == test["answer_key"]
        assert response.json()["solutions"] == {}
    assert client.post(path, json=body).json()["solutions"] == {}
    assert client.post(path + "&include_solutions=true", json=body).json()["solutions"] == test["solutions"]


def test_trusted_assignment_read_uses_the_session_identity(policy):
    client, _test, assignment, _clock, headers = policy
    rows = client.get("/api/assignments?batch_id=99&student_key=ben", headers=headers).json()
    assert [row["assignment_id"] for row in rows] == [assignment["id"]]
    assert client.get("/api/assignments", headers=student_headers(batch_id=99)).json() == []


def test_unassigned_staff_test_cannot_bypass_withholding(policy):
    client, test, _assignment, _clock, headers = policy
    path = f"/api/tests/{test['id']}/attempts"
    for suffix in ("/start", "?include_key=true"):
        error(client.post(path + suffix, headers=headers, json={"student_name": "Asha", "attempt_token": "bypass"}),
              403, "not_your_test")


def test_staff_attempt_listing_hides_unshared_practice(policy):
    client, test, _assignment, _clock, headers = own_practice(policy)
    path = f"/api/tests/{test['id']}/attempts"
    response = client.post(path, headers=headers, json={"student_name": "Asha", "answers": {}})
    assert response.status_code == 200, response.text
    assert client.get(path).json() == []
    sid = response.json()["submission_id"]
    assert client.post(f"/api/me/submissions/{sid}/share", headers=headers, json={"shared": True}).status_code == 200
    assert [row["id"] for row in client.get(path).json()] == [response.json()["id"]]


def test_past_due_retake_is_not_advertised_as_open(policy):
    client, test, assignment, clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    assert submit(policy).status_code == 200
    clock[0] += timedelta(days=30)
    row = client.get("/api/assignments", headers=headers).json()[0]
    assert row["access"] == "past_due" and row["attempt"] is not None


def test_retest_upgrades_self_reported_completion_to_evidence(policy):
    import database

    client, test, _assignment, _clock, headers = own_practice(policy)
    with database.SessionLocal() as db:
        action = database.PlanAction(student_key="asha", title="Check retention", kind="practice", status="done",
                                     completion_type="self_reported")
        db.add(action)
        db.commit()
        action_id = action.id
    response = client.post(f"/api/tests/{test['id']}/attempts", headers=headers,
        json={"student_name": "Asha", "action_id": action_id, "answers": {q["qid"]: ["A"] for q in test["questions"]}})
    assert response.status_code == 200 and response.json()["action_completed"]
    with database.SessionLocal() as db:
        action = db.get(database.PlanAction, action_id)
        assert action.completion_type == "evidence" and action.evidence_attempt_id == response.json()["id"]


def test_offline_and_ist_due_date_apply_to_start_and_submit(policy):
    import database

    client, test, assignment, clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    with database.SessionLocal() as db:
        db.get(database.TestAssignment, assignment["id"]).delivery_mode = "offline"
        db.commit()
    body = {"assignment_id": assignment["id"], "attempt_token": "new", "student_name": "Asha"}
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers, json=body), 409, "offline_assignment")
    error(submit(policy), 409, "offline_assignment")
    assert client.get("/api/assignments", params={"student_key": "asha"}).json()[0]["access"] == "offline"
    with database.SessionLocal() as db:
        db.get(database.TestAssignment, assignment["id"]).delivery_mode = "online"
        db.get(database.TestAssignment, assignment["id"]).due_date = "2026-12-09"
        db.commit()
    clock[0] = datetime(2026, 12, 9, 18, 30, tzinfo=timezone.utc)
    error(client.post(f"/api/tests/{test['id']}/attempts/start", headers=headers, json=body), 409, "past_due")
    error(submit(policy), 409, "past_due")
    error(submit(policy, token="missing"), 409, "not_started")
    assert client.get("/api/assignments", params={"student_key": "ben"}).json()[0]["access"] == "past_due"


@pytest.mark.parametrize("answered,completed", [(2, False), (5, True)])
def test_only_valid_nonpartial_submission_completes_an_action(policy, answered, completed):
    import database

    client, test, assignment, _clock, headers = policy
    with database.SessionLocal() as db:
        action = database.PlanAction(student_key="asha", title="Practice Physics", kind="practice", status="pending", pending_key="pending")
        db.add(action)
        db.commit()
        action_id = action.id
    start(client, test["id"], assignment["id"], "device-one", headers)
    answers = {q["qid"]: ["A"] for q in test["questions"][:answered]}
    error(submit(policy, answers=answers, action_id=999), 422, "unknown_action")
    out = submit(policy, answers=answers, action_id=action_id).json()
    assert out["action_completed"] is completed and out["partial_attempt"] is (not completed)
    with database.SessionLocal() as db:
        action = db.get(database.PlanAction, action_id)
        assert action.status == ("done" if completed else "pending")
        assert action.evidence_attempt_id == (out["id"] if completed else None)
        assert action.evidence_submission_id == (out["submission_id"] if completed else None)
        assert action.completion_type == ("evidence" if completed else None)
        assert action.pending_key == (None if completed else "pending")


def test_wrong_student_action_and_done_action_are_handled(policy):
    import database

    client, test, assignment, clock, headers = policy
    with database.SessionLocal() as db:
        other = database.PlanAction(student_key="ben", title="Other", kind="practice")
        done = database.PlanAction(student_key="asha", title="Done", kind="practice", status="done", completed_at=clock[0],
                                   evidence_attempt_id=42, evidence_submission_id=43, completion_type="evidence")
        db.add_all([other, done])
        db.commit()
        other_id, done_id = other.id, done.id
    start(client, test["id"], assignment["id"], "device-one", headers)
    error(submit(policy, action_id=other_id), 422, "unknown_action")
    assert submit(policy, action_id=done_id).json()["action_completed"] is True
    with database.SessionLocal() as db:
        done = db.get(database.PlanAction, done_id)
        assert (done.evidence_attempt_id, done.evidence_submission_id, done.completed_at) == (42, 43, clock[0])


def test_own_practice_sessions_expire_and_use_viewers_batch(policy):
    client, test, _assignment, clock, headers = own_practice(policy)
    session = start(client, test["id"], None, "own", headers)
    assert session["max_attempts"] is None
    assert start(client, test["id"], None, "own", headers) == session
    clock[0] += timedelta(minutes=session["duration_min"] + 3)
    error(client.post(f"/api/tests/{test['id']}/attempts", headers=headers,
                      json={"student_name": "Asha", "attempt_token": "own"}), 409, "attempt_expired")
    out = client.post(f"/api/tests/{test['id']}/attempts", headers=headers, json={"student_name": "Asha"}).json()
    import database

    with database.SessionLocal() as db:
        sheet = db.get(database.StudentSubmission, out["submission_id"])
        assert (sheet.origin, sheet.batch_id, sheet.assignment_id) == ("student", 1, None)


def test_saved_answers_can_be_submitted_without_resending_them_and_release_reveals_marks(policy):
    import database

    client, test, assignment, _clock, headers = policy
    start(client, test["id"], assignment["id"], "device-one", headers)
    answers = {q["qid"]: test["answer_key"][q["qid"]][:1] for q in test["questions"]}
    assert client.put(f"/api/tests/{test['id']}/attempts/device-one", headers=headers,
                      json={"answers": answers}).status_code == 200
    first = submit(policy).json()
    assert first["result_withheld"] and not first["partial_attempt"]
    with database.SessionLocal() as db:
        sheet = db.get(database.StudentSubmission, first["submission_id"])
        sheet.result = database.EvaluationResult(total_score=40, total_marks=40, overall_mastery=100,
            topic_mastery=[], roi_recommendations=[], strengths_gaps={}, question_evaluations=[], release_status="RELEASED")
        db.commit()
    visible = submit(policy).json()
    assert not visible["result_withheld"] and visible["score"] == visible["max_score"] == 40
    assert visible["answer_key"] == test["answer_key"]
    row = client.get("/api/assignments", params={"student_key": "asha"}).json()[0]
    assert not row["attempt"]["result_withheld"] and row["attempt"]["score"] == 40


def test_immediate_results_and_viewer_batch_override_last_sheet(policy):
    import database

    client, test, assignment, _clock, headers = policy
    client.patch(f"/api/tests/{test['id']}/assignments/{assignment['id']}", json={"result_visibility": "immediate"})
    start(client, test["id"], assignment["id"], "device-one", headers)
    answers = {q["qid"]: test["answer_key"][q["qid"]][:1] for q in test["questions"]}
    out = submit(policy, answers=answers).json()
    assert not out["result_withheld"] and out["score"] == 40
    with database.SessionLocal() as db:
        batch = database.Batch(name="Other", exam_type="Mock", institution_id=1)
        db.add(batch)
        db.flush()
        db.get(database.StudentSubmission, out["submission_id"]).batch_id = batch.id
        db.commit()
    own_test = own_practice(policy)[1]
    own = client.post(f"/api/tests/{own_test['id']}/attempts", headers=headers, json={"student_name": "Asha"}).json()
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, own["submission_id"]).batch_id == 1


def test_retry_token_cannot_link_another_students_action_as_evidence(policy):
    import database

    client, test, _assignment, _clock, _headers = policy
    answers = {q["qid"]: ["A"] for q in test["questions"]}
    path = f"/api/tests/{test['id']}/attempts"
    original = client.post(path, json={"student_name": "Asha", "attempt_token": "legacy", "answers": answers})
    assert original.status_code == 200, original.text
    with database.SessionLocal() as db:
        action = database.PlanAction(student_key="ben", title="Practice", kind="practice", status="pending")
        db.add(action)
        db.commit()
        action_id = action.id
    error(client.post(path, json={"student_name": "Ben", "attempt_token": "legacy", "answers": answers,
                                 "action_id": action_id}), 422, "unknown_action")
    with database.SessionLocal() as db:
        assert db.get(database.PlanAction, action_id).status == "pending"
        assert db.query(database.TestAttempt).count() == 1
