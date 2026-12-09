"""Saved-paper uploads and ownership of self-reported practice timing."""
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

import database
import hashing
import practice_tests
from tests.test_contract import check_interface

NAME, ROLL = "Asha Rao", "A-18"
KEY = hashing.student_ref_for(NAME, ROLL)
START = "2026-01-02T09:00:00+05:30"
FINISH = "2026-01-02T09:45:00+05:30"


@pytest.fixture
def saved(bare_client, monkeypatch):
    import ai
    import pipeline

    queued, drafted = [], []

    def no_draft(*args, **kwargs):
        drafted.append(True)
        raise AssertionError("A saved paper already has its key")

    monkeypatch.setattr(ai, "parse_rubric", no_draft)
    monkeypatch.setattr(ai, "parse_rubric_pages", no_draft)
    monkeypatch.setattr(pipeline, "process_submission", lambda *args, **kwargs: queued.append((args, kwargs)))
    with database.SessionLocal() as db:
        paper = database.BankPaper(slug="test-sheet", language="English", title="NEET paper", exam="NEET",
                                   year=2019, file_sha256="a" * 64, source_name="paper.pdf")
        db.add(paper)
        db.flush()
        question = database.BankQuestion(paper_id=paper.id, number=1, qid="test-sheet-q1", subject="Physics",
                                        section="Physics", chapter="Motion", question_text="Speed is distance over?",
                                        options=["Time", "Mass", "Force", "Area"], answer=["A"], image_path="",
                                        content_hash="b" * 64)
        db.add(question)
        db.flush()
        test = database.PracticeTest(title="Motion practice", kind="practice", blueprint={"Physics": 1},
                                     seed=1, qids=[question.qid], origin="student", student_key=KEY,
                                     content_snapshot=practice_tests.content_snapshot([question]))
        db.add(test)
        db.commit()
        test_id = test.id
    return bare_client, test_id, queued, drafted


def send(saved, png_bytes, **data):
    client, test_id, _, _ = saved
    return client.post(f"/api/tests/{test_id}/sheets", files={"file": ("sheet.png", png_bytes, "image/png")},
                       data={"student_name": NAME, "roll_no": ROLL, "origin": "student", **data})


def headers(key=KEY):
    from config import get_settings
    return {"X-3iLens-Internal-Token": get_settings().internal_api_token, "X-3iLens-Student-Key": key,
            "X-3iLens-Student-Demo": "0"}


def test_own_sheet_uses_the_saved_key_and_records_custody_and_self_report(saved, png_bytes):
    client, test_id, queued, drafted = saved
    with database.SessionLocal() as db:
        db.query(database.BankQuestion).one().answer = ["B"]
        db.commit()
    response = send(saved, png_bytes, self_reported_started_at=START, self_reported_finished_at=FINISH,
                    test_conditions="timed, closed book", language_hints="hi,en")
    assert response.status_code == 202, response.text
    check_interface(response.json(), "Submission")
    assert "answer_key" not in response.json()
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, response.json()["id"])
        test = db.get(database.PracticeTest, test_id)
        expected = practice_tests._rubric(db, test, practice_tests.questions(db, test))
        assert (row.origin, row.test_id, row.assignment_id, row.student_ref) == ("student", test_id, None, KEY)
        assert row.rubric_id == expected.id and row.rubric.source == "saved_test"
        assert row.rubric.content["questions"][0]["correct_option"] == "A"
        assert row.self_reported_started_at == datetime.fromisoformat(START)
        assert row.self_reported_finished_at == datetime.fromisoformat(FINISH)
        assert row.test_conditions == "timed, closed book"
        assert row.language_hints == ["hi", "en"]
        assert row.file_hash and row.page_count == 1 and row.file_size == len(png_bytes)
        assert Path(row.file_path).read_bytes() == png_bytes
        assert any(f"Answer sheet for saved test {test_id}" in entry["message"] for entry in row.processing_log)
        assert any("Self-reported:" in entry["message"] and "not verified" in entry["message"]
                   for entry in row.processing_log)
        assert row.started_at is None and row.completed_at is None
    assert queued == [((response.json()["id"],), {})] and drafted == []


def test_another_students_test_is_forbidden_before_storage(saved, png_bytes):
    response = send(saved, png_bytes, student_name="Other Student", roll_no="B-19")
    assert (response.status_code, response.json()["code"]) == (403, "not_your_test")
    with database.SessionLocal() as db:
        assert db.query(database.StudentSubmission).count() == 0


def test_staff_printed_copy_keeps_the_assignment_and_its_batch(saved, png_bytes):
    _, test_id, _, _ = saved
    with database.SessionLocal() as db:
        batch = database.Batch(name="NEET-B", exam_type="Mock", institution_id=1)
        db.add(batch)
        db.flush()
        assignment = database.TestAssignment(test_id=test_id, batch_id=batch.id, due_date="2026-12-20")
        db.add(assignment)
        db.commit()
        assignment_id, batch_id = assignment.id, batch.id
    response = send(saved, png_bytes, origin="staff", assignment_id=str(assignment_id), batch_id="1")
    assert response.status_code == 202, response.text
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, response.json()["id"])
        assert (row.origin, row.assignment_id, row.batch_id) == ("staff", assignment_id, batch_id)


def test_printed_copy_of_a_direct_assignment_uses_the_chosen_or_latest_batch(saved, png_bytes):
    _, test_id, _, _ = saved
    with database.SessionLocal() as db:
        batch = database.Batch(name="NEET-B", exam_type="NEET", institution_id=1)
        assignment = database.TestAssignment(test_id=test_id, batch_id=None, due_date="2026-12-20")
        db.add_all([batch, assignment])
        db.flush()
        db.add(database.TestAssignmentRecipient(assignment_id=assignment.id, email="asha@example.com"))
        db.commit()
        assignment_id, batch_id = assignment.id, batch.id
    first = send(saved, png_bytes, origin="staff", assignment_id=str(assignment_id), batch_id=str(batch_id))
    second = send(saved, png_bytes, origin="staff", assignment_id=str(assignment_id))
    assert first.status_code == second.status_code == 202, (first.text, second.text)
    with database.SessionLocal() as db:
        for response in (first, second):
            row = db.get(database.StudentSubmission, response.json()["id"])
            assert (row.assignment_id, row.batch_id, row.origin) == (assignment_id, batch_id, "staff")


@pytest.mark.parametrize("fields", [
    {"self_reported_started_at": "bad"},
    {"self_reported_started_at": FINISH, "self_reported_finished_at": START},
    {"self_reported_started_at": START, "self_reported_finished_at": START},
    {"self_reported_started_at": "2026-01-01T00:00:00Z", "self_reported_finished_at": "2026-01-02T00:00:00Z"},
    {"self_reported_finished_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()},
    {"test_conditions": "x" * 301},
])
def test_bad_self_report_is_rejected_without_a_submission(saved, png_bytes, fields):
    response = send(saved, png_bytes, **fields)
    assert response.status_code == 422, response.text
    with database.SessionLocal() as db:
        assert db.query(database.StudentSubmission).count() == 0
    assert saved[2] == []


@pytest.mark.parametrize("origin", ["staff", "student"])
def test_unknown_assignment_is_rejected(saved, png_bytes, origin):
    response = send(saved, png_bytes, origin=origin, assignment_id="999")
    assert (response.status_code, response.json()["code"]) == (422, "unknown_assignment")
    with database.SessionLocal() as db:
        assert db.query(database.StudentSubmission).count() == 0


def test_an_assignment_for_another_test_is_rejected(saved, png_bytes):
    with database.SessionLocal() as db:
        other = database.PracticeTest(title="Other paper", kind="practice", blueprint={"Physics": 1}, seed=2, qids=[])
        db.add(other)
        db.flush()
        assignment = database.TestAssignment(test_id=other.id, batch_id=1, due_date="2026-12-20")
        db.add(assignment)
        db.commit()
        assignment_id = assignment.id
    response = send(saved, png_bytes, origin="staff", assignment_id=str(assignment_id))
    assert (response.status_code, response.json()["code"]) == (422, "unknown_assignment")


def test_printed_copies_of_a_draft_test_are_refused(saved, png_bytes):
    with database.SessionLocal() as db:
        db.get(database.PracticeTest, saved[1]).status = "draft"
        db.commit()
    response = send(saved, png_bytes, origin="staff")
    assert (response.status_code, response.json()["code"]) == (409, "test_not_approved")
    assert saved[2] == []


def test_unknown_test(saved, png_bytes):
    response = saved[0].post("/api/tests/999/sheets", files={"file": ("sheet.png", png_bytes)})
    assert (response.status_code, response.json()["code"]) == (404, "unknown_test")


def test_rejected_file_is_discarded(saved):
    from config import get_settings
    response = send(saved, b"%PDF-1.7\ncorrupt")
    assert (response.status_code, response.json()["code"]) == (422, "corrupt_pdf")
    assert list(get_settings().upload_dir.iterdir()) == []
    with database.SessionLocal() as db:
        assert db.query(database.StudentSubmission).count() == 0


def test_duplicate_keeps_originals_and_logs_the_existing_upload(saved, png_bytes):
    first = send(saved, png_bytes).json()
    second = send(saved, png_bytes).json()
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, second["id"])
        previous = db.get(database.StudentSubmission, first["id"])
        assert row.file_path != previous.file_path
        assert Path(row.file_path).is_file() and Path(previous.file_path).is_file()
        assert any(f"Same file bytes as submission #{first['id']}" in log["message"] for log in row.processing_log)


def test_batch_selection_uses_explicit_batch_then_the_latest_sheet(saved, png_bytes):
    with database.SessionLocal() as db:
        batch = database.Batch(name="NEET-C", exam_type="Mock", institution_id=1)
        db.add(batch)
        db.commit()
        batch_id = batch.id
    first = send(saved, png_bytes, batch_id=str(batch_id))
    second = send(saved, png_bytes)
    assert first.status_code == second.status_code == 202
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, first.json()["id"]).batch_id == batch_id
        assert db.get(database.StudentSubmission, second.json()["id"]).batch_id == batch_id


def test_staff_is_the_default_origin(saved, png_bytes):
    client, test_id, _, _ = saved
    response = client.post(f"/api/tests/{test_id}/sheets", data={"student_name": NAME},
                           files={"file": ("sheet.png", png_bytes, "image/png")})
    assert response.status_code == 202
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, response.json()["id"]).origin == "staff"


def test_the_shared_file_checks_keep_voice_metadata_when_enabled(saved, wav_bytes, monkeypatch):
    monkeypatch.setenv("VOICE_ANSWERS", "1")
    response = saved[0].post(f"/api/tests/{saved[1]}/sheets", data={"student_name": NAME, "roll_no": ROLL,
                            "origin": "student"}, files={"file": ("answer.wav", wav_bytes, "audio/wav")})
    assert response.status_code == 202, response.text
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, response.json()["id"])
        assert row.input_kind == database.INPUT_VOICE and row.audio_seconds == 1
        assert row.rubric.source == "saved_test" and row.test_id == saved[1]


def test_an_intake_failure_discards_the_stored_file_and_rolls_back(saved, png_bytes, monkeypatch):
    import paper_detect
    from config import get_settings

    def fail(*args, **kwargs):
        raise RuntimeError("Inspection failed")

    monkeypatch.setattr(paper_detect, "paper_notice", fail)
    response = send(saved, png_bytes)
    assert response.status_code == 500
    assert list(get_settings().upload_dir.iterdir()) == []
    with database.SessionLocal() as db:
        assert db.query(database.StudentSubmission).count() == 0
    assert saved[2] == []


def test_self_report_requires_internal_token(saved, png_bytes):
    response = send(saved, png_bytes)
    update = saved[0].put(f"/api/me/submissions/{response.json()['id']}/self-report", json={})
    assert update.status_code == 401


def test_self_report_hides_other_students_sheet(saved, png_bytes):
    response = send(saved, png_bytes)
    update = saved[0].put(f"/api/me/submissions/{response.json()['id']}/self-report", json={}, headers=headers("other"))
    assert update.status_code == 404
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, response.json()["id"]).self_reported_started_at is None


def test_self_report_rejects_a_staff_sheet(saved, png_bytes):
    response = send(saved, png_bytes, origin="staff")
    update = saved[0].put(f"/api/me/submissions/{response.json()['id']}/self-report", json={}, headers=headers())
    assert (update.status_code, update.json()["code"]) == (409, "not_own_practice")
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, response.json()["id"]).self_reported_started_at is None


def test_self_report_saves_and_can_be_corrected_or_cleared(saved, png_bytes):
    response = send(saved, png_bytes)
    path = f"/api/me/submissions/{response.json()['id']}/self-report"
    update = saved[0].put(path, headers=headers(), json={"self_reported_started_at": START,
                         "self_reported_finished_at": FINISH, "test_conditions": "closed book"})
    assert update.status_code == 200, update.text
    check_interface(update.json(), "Submission")
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, response.json()["id"])
        assert row.self_reported_started_at == datetime.fromisoformat(START)
        assert row.self_reported_finished_at == datetime.fromisoformat(FINISH)
        assert row.test_conditions == "closed book"
        assert "not verified" in row.processing_log[-1]["message"]
    invalid = saved[0].put(path, headers=headers(), json={"self_reported_started_at": FINISH,
                              "self_reported_finished_at": START})
    assert invalid.status_code == 422
    with database.SessionLocal() as db:
        assert db.get(database.StudentSubmission, response.json()["id"]).self_reported_started_at == datetime.fromisoformat(START)
    assert saved[0].put(path, headers=headers(), json={}).status_code == 200
    with database.SessionLocal() as db:
        row = db.get(database.StudentSubmission, response.json()["id"])
        assert row.self_reported_started_at is None and row.self_reported_finished_at is None and row.test_conditions is None
