"""Corrections preserve the source reading and every previous grade."""
import pytest


def viewer_headers(sub, db_session):
    import hashing
    from config import get_settings
    from database import StudentSubmission
    sheet = db_session.get(StudentSubmission, sub["id"])
    return {
        "X-3iLens-Internal-Token": get_settings().internal_api_token,
        "X-3iLens-Student-Key": hashing.student_key(sheet),
        "X-3iLens-Student-Name": "Aarav Sharma",
        "X-3iLens-Student-Demo": "0",
    }


def test_completed_correction_archives_and_regrades_without_ocr(upload, fake_ai, client, ai_ready, db_session):
    from database import EvaluationVersion, OcrReview
    from sqlalchemy import select
    sub = upload().json()
    before = client.get(f"/api/submissions/{sub['id']}/ocr").json()
    response = client.post(f"/api/submissions/{sub['id']}/review", json={
        "action": "correct", "reviewer": "Dr Test", "answers": [{"question": 2, "answer": "Corrected working"}],
    })
    assert response.status_code == 202, response.text
    assert fake_ai.calls == {"preprocess": 1, "ocr": 1, "evaluation": 2}
    result = client.get(f"/api/results/{sub['id']}").json()
    assert result["release"]["status"] == "PROVISIONAL"
    assert result["question_evaluations"][1]["student_answer"] == "Corrected working"
    archive = db_session.scalar(select(EvaluationVersion).where(EvaluationVersion.submission_id == sub["id"]))
    assert archive.version == 1 and archive.total_score == 14
    audit = db_session.scalar(select(OcrReview).where(OcrReview.submission_id == sub["id"]))
    assert len(audit.before["answers"]) == 5
    assert audit.before["answers"][1]["answer"] == before["answers"][1]["answer"]
    assert audit.after["changed_questions"] == [2]
    assert any(e["message"] == "Re-graded after a teacher corrected 1 answers; release again."
               for e in result["processing_log"])


def test_completed_approve_records_equal_snapshots_without_regrade(upload, fake_ai, client, db_session):
    from database import OcrReview
    from sqlalchemy import select
    sub = upload().json()
    response = client.post(f"/api/submissions/{sub['id']}/review", json={"action": "approve", "reviewer": "Dr Test"})
    assert response.status_code == 202 and response.json()["status"] == "COMPLETED"
    assert fake_ai.calls["evaluation"] == 1
    audit = db_session.scalar(select(OcrReview).where(OcrReview.submission_id == sub["id"]))
    assert audit.before == audit.after and len(audit.before["answers"]) == 5


@pytest.mark.parametrize("action", ["approve", "correct"])
@pytest.mark.parametrize("held", [False, True])
def test_student_can_review_own_upload(action, held, upload, fake_ai, client, ai_ready, db_session):
    from database import OcrReview, StudentSubmission
    from sqlalchemy import select
    if held:
        fake_ai.answer_confidence = 0.55
    sub = upload().json()
    sheet = db_session.get(StudentSubmission, sub["id"])
    sheet.origin = "student"
    db_session.commit()
    response = client.post(f"/api/me/submissions/{sub['id']}/self-review", headers=viewer_headers(sub, db_session), json={
        "action": action, "answers": [{"question": 1, "answer": "My corrected answer"}] if action == "correct" else [],
    })
    assert response.status_code == 202, response.text
    db_session.expire_all()
    current = db_session.get(StudentSubmission, sub["id"])
    assert current.status == "COMPLETED" and current.result is not None
    result = client.get(f"/api/me/results/{sub['id']}", headers=viewer_headers(sub, db_session))
    assert result.status_code == 200, result.text
    if action == "correct":
        assert current.result.question_evaluations[0]["student_answer"] == "My corrected answer"
    review = db_session.scalar(select(OcrReview).where(OcrReview.submission_id == sub["id"]))
    assert review.reviewer == "Aarav Sharma (student, own upload)"
    assert fake_ai.calls["ocr"] == 1


def test_student_review_rejects_staff_other_students_and_missing_token(upload, fake_ai, client, db_session):
    sub = upload().json()
    url = f"/api/me/submissions/{sub['id']}/self-review"
    headers = viewer_headers(sub, db_session)
    response = client.post(url, headers=headers, json={"action": "approve"})
    assert response.status_code == 403 and response.json()["code"] == "teacher_review"
    assert response.json()["detail"] == "Corrections to institute tests are made by your teacher."
    assert client.post(url, headers={**headers, "X-3iLens-Student-Key": "someone-else"}, json={"action": "approve"}).status_code == 404
    assert client.post(url, json={"action": "approve"}).status_code == 401
    assert client.post(url, headers={**headers, "X-3iLens-Internal-Token": "wrong-token"}, json={"action": "approve"}).status_code == 401


def test_student_cannot_rewrite_an_online_attempt(upload, fake_ai, client, db_session):
    from database import PracticeTest, StudentSubmission, TestAttempt
    sub = upload().json()
    sheet = db_session.get(StudentSubmission, sub["id"])
    sheet.origin = "student"
    test = PracticeTest(title="Own practice", kind="practice", blueprint={"Physics": 1}, seed=1, qids=["q1"],
                        origin="student")
    db_session.add(test)
    db_session.flush()
    db_session.add(TestAttempt(
        test_id=test.id, student_name=sheet.student_name, answers={}, score=0, max_score=4, correct=0, wrong=0, blank=1,
        per_section={}, submission_id=sheet.id,
    ))
    db_session.commit()
    response = client.post(f"/api/me/submissions/{sub['id']}/self-review", headers=viewer_headers(sub, db_session),
                           json={"action": "correct", "answers": [{"question": 1, "answer": "D"}]})
    assert response.status_code == 403 and response.json()["code"] == "online_attempt"
    assert fake_ai.calls["evaluation"] == 1


def test_low_confidence_answers_are_stored_without_a_new_hold(upload, fake_ai, client, monkeypatch):
    import ai
    original = fake_ai.run_ocr
    def read(*args, **kwargs):
        result = original(*args, **kwargs)
        result.answers[0].confidence = 0.5
        return result
    monkeypatch.setattr(ai, "run_ocr", read)
    sub = upload().json()
    result = client.get(f"/api/results/{sub['id']}").json()
    assert result["submission"]["status"] == "COMPLETED"
    assert result["submission"]["low_confidence_answers"] == 1
    confirmed = client.post(f"/api/submissions/{sub['id']}/review", json={
        "action": "approve", "reviewer": "Dr Test", "answers": [{"question": 1, "answer": ""}],
    })
    assert confirmed.status_code == 202 and confirmed.json()["low_confidence_answers"] == 0
    assert client.get(f"/api/submissions/{sub['id']}/ocr").json()["answers"][0]["confidence"] == 1


def test_sheets_graded_before_the_column_get_their_hard_to_read_count(upload, fake_ai, client, monkeypatch, db_session):
    import ai
    import database
    from database import StudentSubmission
    original = fake_ai.run_ocr
    def read(*args, **kwargs):
        result = original(*args, **kwargs)
        result.answers[0].confidence = 0.5
        return result
    monkeypatch.setattr(ai, "run_ocr", read)
    sub = upload().json()
    assert client.get(f"/api/results/{sub['id']}").json()["submission"]["status"] == "COMPLETED"
    sheet = db_session.get(StudentSubmission, sub["id"])
    sheet.low_confidence_answers = 0  # as the migration left every older sheet
    db_session.commit()
    database._backfill_low_confidence_answers(database.get_engine())
    database._backfill_low_confidence_answers(database.get_engine())
    db_session.expire_all()
    assert db_session.get(StudentSubmission, sub["id"]).low_confidence_answers == 1
    assert client.get(f"/api/results/{sub['id']}").json()["submission"]["low_confidence_answers"] == 1
    confirmed = client.post(f"/api/submissions/{sub['id']}/review", json={
        "action": "approve", "reviewer": "Dr Test", "answers": [{"question": 1, "answer": ""}],
    })
    assert confirmed.status_code == 202 and confirmed.json()["low_confidence_answers"] == 0
    database._backfill_low_confidence_answers(database.get_engine())
    db_session.expire_all()
    assert db_session.get(StudentSubmission, sub["id"]).low_confidence_answers == 0


def test_typed_review_keeps_zero_low_confidence_count(upload, fake_ai, client, tmp_path):
    import json
    sub = upload().json()
    path = tmp_path / "artifacts" / str(sub["id"]) / "ocr.json"
    transcript = json.loads(path.read_text(encoding="utf-8"))
    for answer in transcript["answers"]:
        answer.update(source="typed", confidence=0.7)
    path.write_text(json.dumps(transcript), encoding="utf-8")
    response = client.post(f"/api/submissions/{sub['id']}/review", json={
        "action": "approve", "reviewer": "Dr Test", "answers": [{"question": 1, "answer": ""}],
    })
    assert response.status_code == 202 and response.json()["low_confidence_answers"] == 0


@pytest.mark.parametrize("action", ["approve", "correct"])
def test_completed_legacy_review_preserves_other_recorded_answers(
    action, upload, fake_ai, client, ai_ready, monkeypatch, tmp_path,
):
    import pipeline
    sub = upload().json()
    original = client.get(f"/api/results/{sub['id']}").json()
    read = pipeline.stored_transcript
    def missing_raw(sid):
        if (tmp_path / "artifacts" / str(sid) / pipeline.REVIEWED_OCR_FILE).exists():
            return read(sid)
        return None, None, {}
    monkeypatch.setattr(pipeline, "stored_transcript", missing_raw)
    response = client.post(f"/api/submissions/{sub['id']}/review", json={
        "action": action, "reviewer": "Dr Test",
        "answers": [{"question": 1, "answer": "Updated answer"}] if action == "correct" else [],
    })
    assert response.status_code == 202, response.text
    current = client.get(f"/api/results/{sub['id']}").json()
    without_confirmation = lambda rows: [{k: v for k, v in q.items() if k != "review_confirmed"} for q in rows]
    assert without_confirmation(current["question_evaluations"][1:]) == without_confirmation(original["question_evaluations"][1:])
    if action == "approve":
        assert all(q["review_confirmed"] for q in current["question_evaluations"])
    assert fake_ai.calls["ocr"] == 1
    assert fake_ai.calls["evaluation"] == (2 if action == "correct" else 1)
