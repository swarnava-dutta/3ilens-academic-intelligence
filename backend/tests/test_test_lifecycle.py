"""Paper approval, assignment edits, immutable content and fresh question draws."""
import pytest

from tests.test_practice_tests import api, approve, bank, student_headers, start  # noqa: F401
from tests.test_contract import check_interface


def test_objective_defaults_and_approval_lock(api):
    mock = api.post("/api/tests", json={"seed": 7}).json()
    practice = api.post("/api/tests", json={"blueprint": {"Physics": 5}}).json()
    own = api.post("/api/tests", json={"blueprint": {"Physics": 5}, "origin": "student", "student_key": "asha",
                                      "delivery_format": "online", "action_id": 22, "prior_submission_id": 33}).json()
    assert (mock["objective"], practice["objective"]) == ("full_mock", "practice")
    assert mock["status"] == practice["status"] == "draft"
    assert own["status"] == "approved" and own["approved_by"] == "student (own practice)"
    assert own["approved_at"] and own["action_id"] == 22 and own["delivery_format"] == "online"
    path = f"/api/tests/{practice['id']}"
    rejected = api.post(path + "/assignments", json={"batch_id": 1, "due_date": "2026-12-20"})
    assert (rejected.status_code, rejected.json()["code"]) == (409, "test_not_approved")
    approved = api.post(path + "/approve", json={"reviewer_name": "  Teacher   One "}).json()
    check_interface(approved, "TestSummary")
    assert approved["status"] == "approved" and approved["approved_by"] == "Teacher One"
    assert api.post(path + "/approve", json={"reviewer_name": "Other"}).json() == approved
    assert api.get(path).json()["approved_at"] == approved["approved_at"]
    import database

    with database.SessionLocal() as db:
        test = db.get(database.PracticeTest, own["id"])
        assert test.prior_submission_id == 33
        test = db.get(database.PracticeTest, mock["id"])
        test.status = test.objective = None
        db.commit()
    assert api.post(f"/api/tests/{mock['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"}).status_code == 200
    assert api.get(f"/api/tests/{mock['id']}").json()["objective"] == "full_mock"


def test_assignment_duplicate_and_patch_preserve_rules(api):
    test = api.post("/api/tests", json={"blueprint": {"Physics": 5}, "objective": "topic_diagnostic"}).json()
    approve(api, test["id"])
    path = f"/api/tests/{test['id']}/assignments"
    body = {"batch_id": 1, "due_date": "2026-12-20", "delivery_mode": "offline", "max_attempts": 2,
            "duration_min": 30, "result_visibility": "immediate"}
    first = api.post(path, json=body)
    assert first.status_code == 200, first.text
    assignment = first.json()
    check_interface(assignment, "AssignmentOut")
    assert all(assignment[k] == v for k, v in body.items())
    duplicate = api.post(path, json={**body, "due_date": "2026-12-27"})
    assert (duplicate.status_code, duplicate.json()["code"]) == (409, "already_assigned")
    assert "change its date or rules instead" in duplicate.json()["detail"]
    changed = api.patch(path + f"/{assignment['id']}", json={"due_date": "2026-12-27", "max_attempts": 3}).json()
    assert changed == {**assignment, "due_date": "2026-12-27", "max_attempts": 3}
    cleared = api.patch(path + f"/{assignment['id']}", json={"duration_min": None}).json()
    assert cleared == {**changed, "duration_min": None}
    assert api.patch(path + f"/{assignment['id']}", json={}).json() == cleared
    rejected = api.patch(path + "/999", json={"max_attempts": 2})
    assert (rejected.status_code, rejected.json()["code"]) == (404, "unknown_assignment")
    assert api.get(path).json() == [cleared]
    row = api.get("/api/assignments").json()[0]
    assert row["objective"] == "topic_diagnostic" and row["duration_min"] == 8 and row["access"] == "offline"


def test_snapshot_survives_bank_removal_and_key_edits(api):
    import database
    import practice_tests
    from sqlalchemy import inspect

    original = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 3}, "seed": 7}).json()
    removed, edited = [q["qid"] for q in original["questions"][:2]]
    with database.SessionLocal() as db:
        db.delete(db.query(database.BankQuestion).filter_by(qid=removed).one())
        question = db.query(database.BankQuestion).filter_by(qid=edited).one()
        question.answer, question.question_text, question.options, question.bonus = ["Z"], "Changed", ["Changed"], True
        db.commit()
    reloaded = api.get(f"/api/tests/{original['id']}?include_key=true").json()
    assert reloaded == original
    assert len(original["content_version"]) == 12
    with database.SessionLocal() as db:
        test = db.get(database.PracticeTest, original["id"])
        assert test.content_hash.startswith(original["content_version"])
        rows = practice_tests.questions(db, test)
        assert all(inspect(q).transient for q in rows)
        assert [q.qid for q in rows] == [q["qid"] for q in original["questions"]]
        assert rows[1].answer == original["answer_key"][edited] and not rows[1].bonus
        practice_tests._rubric(db, test, rows)
        assert practice_tests._rubric(db, test, rows).content["paper_code"] == str(test.id)
        assert db.query(database.BankQuestion).filter_by(qid=removed).count() == 0
        assert db.query(database.BankQuestion).filter_by(qid=edited).one().question_text == "Changed"


@pytest.mark.parametrize("source", ["created", "attempted", "session"])
def test_exclude_seen_uses_created_tests_attempts_and_sessions(api, monkeypatch, source):
    import pipeline

    monkeypatch.setattr(pipeline, "process_submission", lambda *args, **kwargs: None)
    previous = api.post("/api/tests", json={"blueprint": {"Physics": 10}, "seed": 7,
        **({"origin": "student", "student_key": "asha"} if source in ("created", "session") else {})}).json()
    if source == "attempted":
        assert api.post(f"/api/tests/{previous['id']}/attempts", json={"student_name": "Asha"}).status_code == 200
    if source == "session":
        start(api, previous["id"], None, "seen", student_headers())
    fresh = api.post("/api/tests", json={"blueprint": {"Physics": 10}, "seed": 7, "exclude_seen": True,
                                        "student_key": "asha"})
    assert fresh.status_code == 200, fresh.text
    assert not {q["qid"] for q in previous["questions"]}.intersection(q["qid"] for q in fresh.json()["questions"])
    short = api.post("/api/tests", json={"blueprint": {"Physics": 50}, "exclude_seen": True, "student_key": "asha"})
    assert (short.status_code, short.json()["code"]) == (422, "not_enough_questions")
    assert "Not enough questions you have not seen yet: turn off Leave out questions I have seen, or widen the chapters or years." in short.json()["detail"]
    assert api.post("/api/tests", json={"blueprint": {"Physics": 50}, "exclude_seen": False, "student_key": "asha"}).status_code == 200


def test_multi_subject_draw_filters_only_the_relevant_subject(api):
    response = api.post("/api/tests", json={"blueprint": {"Physics": 5, "Chemistry": 5, "Biology": 5},
                                          "chapters": ["Physics 0"], "seed": 7})
    assert response.status_code == 200, response.text
    questions = response.json()["questions"]
    assert all(q["chapter"] == "Physics 0" for q in questions if q["section"] == "Physics")
    assert len(questions) == 15 and {q["section"] for q in questions} >= {"Physics", "Chemistry"}
