"""Ownership, personal practice, controlled release and release quality checks."""
from __future__ import annotations

import io
import zipfile
from datetime import timedelta

import pytest

from config import get_settings
from database import OcrReview, PracticeTest, StudentSubmission, TestAssignment as Assignment, utcnow
from internal_auth import INTERNAL_TOKEN_HEADER, STUDENT_DEMO_HEADER, STUDENT_KEY_HEADER
from tests.test_contract import check_interface


def _headers(sub: dict) -> dict[str, str]:
    return {INTERNAL_TOKEN_HEADER: get_settings().internal_api_token,
            STUDENT_KEY_HEADER: sub["student_ref"], STUDENT_DEMO_HEADER: "1" if sub["is_demo"] else "0"}


def _draft(db_session, sid: int, *, source: str = "drafted"):
    sub = db_session.get(StudentSubmission, sid)
    sub.rubric.status = "AUTHOR_DRAFT"
    sub.rubric.source = source
    db_session.commit()
    return sub


def _release(client, sid: int, confirmations=()):
    return client.post(f"/api/results/{sid}/release", json={
        "reviewer_name": "Dr Rao", "confirmations": list(confirmations),
    })


@pytest.mark.parametrize("path", ["submissions", "history", "results/1", "results/1/versions/1", "results/1/pdf"])
def test_student_routes_need_internal_identity(client, path):
    response = client.get(f"/api/me/{path}")
    assert response.status_code == 401 and response.json()["code"] == "internal_only"
    assert client.post("/api/me/submissions/1/share", json={"shared": True}).status_code == 401


def test_invalid_token_and_demo_identity_do_not_grant_access(client, upload, fake_ai):
    sub = upload(origin="student").json()
    headers = _headers(sub)
    headers[INTERNAL_TOKEN_HEADER] = "wrong"
    assert client.get(f"/api/me/results/{sub['id']}", headers=headers).status_code == 401
    headers = {**_headers(sub), STUDENT_DEMO_HEADER: "1"}
    assert client.get(f"/api/me/results/{sub['id']}", headers=headers).status_code == 404


def test_peer_report_version_pdf_and_share_are_not_found(client, upload, fake_ai):
    mine = upload(origin="student").json()
    peer = upload(student_name="Another Student", origin="student").json()
    sid = peer["id"]
    for suffix in ("", "/versions/1", "/pdf", "/pdf?version=1"):
        response = client.get(f"/api/me/results/{sid}{suffix}", headers=_headers(mine))
        missing = client.get(f"/api/me/results/999999{suffix}", headers=_headers(mine))
        assert response.status_code == missing.status_code == 404
        assert response.json() == {"detail": f"Submission {sid} not found.", "code": "not_found"}
        assert response.json()["code"] == missing.json()["code"]
    response = client.post(f"/api/me/submissions/{sid}/share", headers=_headers(mine), json={"shared": True})
    assert response.status_code == 404 and response.json()["code"] == "not_found"
    assert [s["id"] for s in client.get("/api/me/submissions", headers=_headers(mine)).json()] == [mine["id"]]


def test_own_practice_is_visible_now_and_private_to_staff_until_shared(client, upload, fake_ai):
    sub = upload(origin="student").json()
    sid = sub["id"]
    headers = _headers(sub)
    own = client.get(f"/api/me/results/{sid}", headers=headers)
    assert own.status_code == 200
    assert own.json()["submission"]["origin"] == "student"
    assert own.json()["submission"]["shared_with_institute"] is False
    assert own.json()["history"][-1]["submission_id"] == sid
    assert client.get(f"/api/me/results/{sid}/versions/1", headers=headers).status_code == 200
    pdf = client.get(f"/api/me/results/{sid}/pdf", headers=headers)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")
    assert "attachment" in pdf.headers["content-disposition"]
    assert client.get("/api/submissions").json() == []
    for path in (f"/api/results/{sid}", f"/api/reports/{sid}/pdf", f"/api/results/{sid}/versions",
                 f"/api/results/{sid}/versions/1", f"/api/results/{sid}/plan",
                 f"/api/results/{sid}/release-gate", f"/api/deliveries?submission_id={sid}"):
        assert client.get(path).status_code == 404, path
    for operation in ("release", "revoke", "consistency-check"):
        assert client.post(f"/api/results/{sid}/{operation}", json={"reviewer_name": "Dr Rao"}).status_code == 404
    assert client.post("/api/deliveries", json={"submission_ids": [sid]}).status_code == 404
    assert client.get(f"/api/students/{sub['student_ref']}/history").json() == []
    assert client.get("/api/filters").json()["tests"] == []
    estimate = client.get(f"/api/rubrics/{sub['rubric_id']}/reevaluation-estimate").json()
    assert estimate["submission_ids"] == [] and estimate["students"] == 0
    assert sub["rubric_id"] not in [r["id"] for r in client.get("/api/rubrics").json()]  # its key is private too
    bundle = client.get("/api/reports/bundle.zip")
    assert bundle.status_code == 200
    with zipfile.ZipFile(io.BytesIO(bundle.content)) as archive:
        assert archive.namelist() == ["cohort.pdf"]
    shared = client.post(f"/api/me/submissions/{sid}/share", headers=headers, json={"shared": True})
    assert shared.status_code == 200 and shared.json()["shared_with_institute"] is True
    assert client.get(f"/api/results/{sid}").status_code == 200
    assert [s["id"] for s in client.get("/api/submissions").json()] == [sid]
    assert sub["rubric_id"] in [r["id"] for r in client.get("/api/rubrics").json()]
    assert client.get(f"/api/students/{sub['student_ref']}/history").json()[-1]["submission_id"] == sid
    assert client.get("/api/me/history", headers=headers).json()[-1]["current"] is True
    private = client.post(f"/api/me/submissions/{sid}/share", headers=headers, json={"shared": False})
    assert private.status_code == 200 and client.get(f"/api/results/{sid}").status_code == 404
    log = client.get(f"/api/me/results/{sid}", headers=headers).json()["processing_log"]
    assert any(e["message"] == "Shared with the institute by the student." for e in log)
    assert any(e["message"] == "Made private again by the student." for e in log)


def test_staff_sheet_is_withheld_until_release_and_again_after_revoke(client, upload, fake_ai):
    sub = upload().json()
    sid, headers = sub["id"], _headers(sub)
    response = client.get(f"/api/me/results/{sid}", headers=headers)
    assert response.status_code == 202
    pending = response.json()
    check_interface(pending, "ResultPending")
    assert pending["status"] == "COMPLETED" and pending["withheld"] == "awaiting_release"
    assert pending["processing_log"] == []
    row = client.get("/api/me/submissions", headers=headers).json()[0]
    assert row["withheld"] is True
    assert row["total_score"] is row["percentage"] is row["urgency"] is None
    assert client.get("/api/me/history", headers=headers).json() == []
    for suffix in ("/versions/1", "/pdf", "/pdf?version=1"):
        assert client.get(f"/api/me/results/{sid}{suffix}", headers=headers).status_code == 404
    assert client.post(f"/api/me/submissions/{sid}/share", headers=headers, json={"shared": True}).json()["code"] == "not_own_practice"
    released = _release(client, sid, ["key_checked"])
    assert released.status_code == 200, released.text
    assert client.get(f"/api/me/results/{sid}", headers=headers).status_code == 200
    assert client.get("/api/me/history", headers=headers).json()[0]["submission_id"] == sid
    assert client.post(f"/api/results/{sid}/revoke", json={"reviewer_name": "Dr Rao"}).status_code == 200
    assert client.get(f"/api/me/results/{sid}", headers=headers).json()["withheld"] == "awaiting_release"


def test_immediate_assignment_is_visible_without_release(client, upload, fake_ai, db_session):
    sub = upload().json()
    row = db_session.get(StudentSubmission, sub["id"])
    test = PracticeTest(title="Assignment test", kind="practice", blueprint={}, qids=[], seed=1)
    db_session.add(test)
    db_session.flush()
    assignment = Assignment(test_id=test.id, batch_id=row.batch_id, due_date="2026-12-10", result_visibility="immediate")
    db_session.add(assignment)
    db_session.flush()
    row.origin = "assignment"
    row.test_id = test.id
    row.assignment_id = assignment.id
    db_session.commit()
    response = client.get(f"/api/me/results/{row.id}", headers=_headers(sub))
    assert response.status_code == 200, response.text
    assert client.get("/api/me/submissions", headers=_headers(sub)).json()[0]["withheld"] is False


def test_visible_history_excludes_withheld_and_private_history_is_not_in_staff_report(client, upload, fake_ai):
    practice = upload(origin="student").json()
    staff = upload().json()
    sid = staff["id"]
    staff_report = client.get(f"/api/results/{sid}").json()
    assert [h["submission_id"] for h in staff_report["history"]] == [sid]
    headers = _headers(practice)
    rows = client.get("/api/me/history", headers=headers).json()
    assert [r["submission_id"] for r in rows] == [practice["id"]]
    assert rows[-1]["current"]


def test_partial_approval_does_not_clear_other_reading_checks(client, upload, fake_ai, db_session):
    sid = upload().json()["id"]
    row = _draft(db_session, sid, source="saved_test")
    questions = [dict(q) for q in row.result.question_evaluations]
    for q in questions[:2]:
        q["confidence"] = 0.2
    row.result.question_evaluations = questions
    row.low_confidence_answers = 1
    db_session.add(OcrReview(submission_id=sid, reviewer="Dr Rao", action="approve", created_at=utcnow(),
                            after={"confirmed_questions": [1]}))
    db_session.commit()
    gate = client.get(f"/api/results/{sid}/release-gate").json()
    assert next(c for c in gate["checks"] if c["id"] == "hard_to_read_checked")["required"]
    assert _release(client, sid).status_code == 409
    questions = client.get(f"/api/results/{sid}").json()["question_evaluations"]
    assert questions[0]["review_confirmed"] and not questions[1]["review_confirmed"]


def test_student_reports_and_pdfs_remove_worked_marking_details(client, upload, fake_ai, db_session, monkeypatch):
    import reports

    sub = upload(origin="student").json()
    row = db_session.get(StudentSubmission, sub["id"])
    questions = [dict(q) for q in row.result.question_evaluations]
    questions[0].update(evidence="Secret worked solution", marking_note="Secret worked note",
                        marking_breakdown=[{"criterion": "Secret worked step", "marks": 1, "awarded": 1}])
    row.result.question_evaluations = questions
    db_session.commit()
    for suffix in ("", "/versions/1"):
        response = client.get(f"/api/me/results/{sub['id']}{suffix}", headers=_headers(sub))
        assert response.status_code == 200, response.text
        q = response.json()["question_evaluations"][0]
        assert q["marking_breakdown"] == [] and q["marking_note"] is None and q["evidence"] == ""
    rendered = []
    monkeypatch.setattr(reports, "render_student_pdf", lambda out, **kwargs: rendered.append(out) or b"%PDF-test")
    assert client.get(f"/api/me/results/{sub['id']}/pdf", headers=_headers(sub)).status_code == 200
    assert rendered[0].question_evaluations[0].marking_breakdown == []
    assert rendered[0].question_evaluations[0].evidence == ""


def test_withheld_pending_logs_do_not_leak_archived_marks(client, upload, fake_ai, db_session):
    sub = upload().json()
    row = db_session.get(StudentSubmission, sub["id"])
    row.status = "PROCESSING"
    row.processing_log = [{"step": "Re-evaluation", "message": "Archived 20/25 marks", "timestamp": utcnow().isoformat()}]
    db_session.commit()
    response = client.get(f"/api/me/results/{sub['id']}", headers=_headers(sub))
    assert response.status_code == 202 and response.json()["processing_log"] == []
    assert "20/25" not in response.text


def test_revoked_delivery_link_cannot_download_current_marks(client, upload, fake_ai):
    from urllib.parse import urlsplit

    sid = upload().json()["id"]
    assert _release(client, sid, ["key_checked", "hard_to_read_checked", "incomplete_attempt_ok"]).status_code == 200
    delivery = client.post("/api/deliveries", json={"submission_ids": [sid]}).json()[0]
    path = urlsplit(delivery["download_url"]).path
    assert client.get(path).status_code == 200
    assert client.post(f"/api/results/{sid}/revoke", json={"reviewer_name": "Dr Rao"}).status_code == 200
    response = client.get(path)
    assert response.status_code == 409 and response.json()["code"] == "not_released"


def test_student_upload_uses_trusted_identity(client, upload, fake_ai, png_bytes):
    from urllib.parse import quote
    from internal_auth import STUDENT_NAME_HEADER, STUDENT_BATCH_HEADER

    first = upload(origin="student").json()
    headers = {**_headers(first), STUDENT_NAME_HEADER: quote(first["student_name"]),
               STUDENT_BATCH_HEADER: str(first["batch_id"])}
    response = client.post("/api/upload", headers=headers,
        files={"file": ("sheet.png", png_bytes, "image/png")},
        data={"student_name": "Spoofed Name", "origin": "staff", "rubric_id": str(first["rubric_id"])})
    assert response.status_code == 422 and response.json()["code"] == "student_mismatch"
    response = client.post("/api/upload", headers=headers,
        files={"file": ("sheet.png", png_bytes, "image/png")}, data={"rubric_id": str(first["rubric_id"])})
    assert response.status_code == 202, response.text
    assert response.json()["student_name"] == first["student_name"]
    assert response.json()["student_ref"] == first["student_ref"] and response.json()["origin"] == "student"


def test_drafted_key_requires_confirmation_and_logs_it(client, upload, fake_ai, db_session):
    sid = upload().json()["id"]
    _draft(db_session, sid)
    gate = client.get(f"/api/results/{sid}/release-gate")
    assert gate.status_code == 200
    check_interface(gate.json(), "ReleaseGate")
    assert not gate.json()["can_release"]
    assert next(c for c in gate.json()["checks"] if c["id"] == "key_checked")["required"]
    blocked = _release(client, sid)
    assert blocked.status_code == 409 and blocked.json()["code"] == "release_gate"
    assert "answer key" in blocked.json()["detail"]
    assert _release(client, sid, ["key_checked", "hard_to_read_checked"]).status_code == 200
    assert any("Confirmations: key_checked, hard_to_read_checked" in e["message"]
               for e in client.get(f"/api/results/{sid}").json()["processing_log"])


def test_saved_test_key_needs_no_key_confirmation(client, upload, fake_ai, db_session):
    sid = upload().json()["id"]
    _draft(db_session, sid, source="saved_test")
    gate = client.get(f"/api/results/{sid}/release-gate").json()
    assert gate["can_release"]
    assert not next(c for c in gate["checks"] if c["id"] == "key_checked")["required"]
    assert _release(client, sid).status_code == 200


def test_incomplete_attempt_needs_its_own_confirmation(client, upload, fake_ai, db_session):
    sid = upload().json()["id"]
    row = _draft(db_session, sid, source="saved_test")
    questions = [dict(q) for q in row.result.question_evaluations]
    for q in questions[1:]:
        q.update(student_answer="", outcome="BLANK", result_kind="blank", estimated_marks=0)
    row.result.question_evaluations = questions
    db_session.commit()
    blocked = _release(client, sid)
    assert blocked.status_code == 409 and "Only 1 of 5" in blocked.json()["detail"]
    assert _release(client, sid, ["incomplete_attempt_ok"]).status_code == 200


def test_hard_to_read_check_depends_on_a_newer_reading_review(client, upload, fake_ai, db_session):
    sid = upload().json()["id"]
    row = _draft(db_session, sid, source="saved_test")
    row.low_confidence_answers = 1
    questions = [dict(q) for q in row.result.question_evaluations]
    questions[0]["confidence"] = 0.2
    row.result.question_evaluations = questions
    db_session.add(OcrReview(submission_id=sid, reviewer="Dr Rao", action="approve",
                             created_at=row.result.created_at - timedelta(seconds=1)))
    db_session.commit()
    blocked = _release(client, sid)
    assert blocked.status_code == 409 and "Q1" in blocked.json()["detail"]
    assert _release(client, sid, ["hard_to_read_checked"]).status_code == 200
    db_session.add(OcrReview(submission_id=sid, reviewer="Dr Rao", action="approve", created_at=utcnow(),
                            after={"confirmed_questions": [1]}))
    db_session.commit()
    assert client.get(f"/api/results/{sid}/release-gate").json()["can_release"]


def test_unreleased_delivery_is_refused_without_recording_anything(client, upload, fake_ai):
    sid = upload().json()["id"]
    response = client.post("/api/deliveries", json={"submission_ids": [sid]})
    assert response.status_code == 409 and response.json()["code"] == "not_released"
    assert str(sid) in response.json()["detail"]
    assert client.get("/api/deliveries").json() == []


def test_invalid_origin_and_pending_payload(client, upload, fake_ai):
    invalid = upload(origin="assignment")
    assert invalid.status_code == 422 and invalid.json()["code"] == "invalid_origin"
    fake_ai.answer_confidence = 0.1
    sub = upload(origin="student").json()
    student = client.get(f"/api/me/results/{sub['id']}", headers=_headers(sub))
    assert student.status_code == 202 and student.json()["withheld"] is None
    assert student.json()["status"] == "HUMAN_REVIEW_REQUIRED"


def test_archived_student_report_and_pdf_follow_current_release(client, upload, fake_ai, db_session):
    import results_store

    sub = upload().json()
    sid, headers = sub["id"], _headers(sub)
    assert _release(client, sid, ["key_checked"]).status_code == 200
    row = db_session.get(StudentSubmission, sid)
    payload = results_store.result_payload(row.result)
    results_store.archive_current_result(db_session, row, superseded_by_rubric_id=row.rubric_id)
    row.result = results_store.build_evaluation_result(payload, rubric=row.rubric, version=2)
    row.result.release_status = "PROVISIONAL"
    db_session.commit()
    assert client.get(f"/api/me/results/{sid}/versions/1", headers=headers).status_code == 404
    assert client.get(f"/api/me/results/{sid}/pdf?version=1", headers=headers).status_code == 404
    assert _release(client, sid, ["key_checked"]).status_code == 200
    archived = client.get(f"/api/me/results/{sid}/versions/1", headers=headers)
    assert archived.status_code == 200 and archived.json()["superseded"] is True
    pdf = client.get(f"/api/me/results/{sid}/pdf?version=1", headers=headers)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")
    assert "superseded-v1" in pdf.headers["content-disposition"]
    assert client.post(f"/api/results/{sid}/revoke", json={"reviewer_name": "Dr Rao"}).status_code == 200
    assert client.get(f"/api/me/results/{sid}/versions/1", headers=headers).status_code == 404
