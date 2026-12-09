"""A signed-in student reads only their own practice or a test assigned to their batch, the paper of a
timed online assignment stays closed until it can no longer be started, and an attempt in progress is
found before Start (routers/test_routes.py: _student_access, GET /api/tests/{id}/attempts/active)."""
from __future__ import annotations

from tests.test_practice_tests import api, approve, start, student_headers  # noqa: F401 - fixtures
from tests.test_question_bank_api import bank  # noqa: F401 - the bank fixture

DUE = "2026-12-30"


def _test(api, **body):
    created = api.post("/api/tests", json={"blueprint": {"Physics": 5}, **body})
    assert created.status_code == 200, created.text
    return created.json()["id"]


def test_a_student_reads_only_own_or_assigned_tests(api):
    own = _test(api, origin="student", student_key="asha")
    staff = _test(api, title="Staff mock")
    headers = student_headers("Asha", "asha")
    assert api.get(f"/api/tests/{own}", headers=headers).status_code == 200
    unassigned = api.get(f"/api/tests/{staff}", params={"for": "student"}, headers=headers)
    assert unassigned.status_code == 404 and unassigned.json()["code"] == "unknown_test"
    assert api.get(f"/api/tests/{staff}/paper.pdf", headers=headers).status_code == 404
    assert api.get(f"/api/tests/{staff}").status_code == 200  # the staff side is unchanged
    approve(api, staff)
    assert api.post(f"/api/tests/{staff}/assignments", json={"batch_id": 1, "due_date": DUE}).status_code == 200
    body = api.get(f"/api/tests/{staff}", params={"include_key": "true"}, headers=headers).json()
    assert body["questions"] and "answer_key" not in body  # a student never gets the key
    other_batch = student_headers("Ben", "ben", batch_id=99)
    assert api.get(f"/api/tests/{staff}", headers=other_batch).status_code == 404
    assert api.get(f"/api/tests/{own}", headers=student_headers("Ben", "ben")).status_code == 404


def test_an_online_papers_pdf_opens_only_after_the_attempt(api):
    staff = _test(api, title="Timed online")
    approve(api, staff)
    assignment = api.post(f"/api/tests/{staff}/assignments", json={"batch_id": 1, "due_date": DUE}).json()
    headers = student_headers("Asha", "asha")
    closed = api.get(f"/api/tests/{staff}/paper.pdf", headers=headers)
    assert closed.status_code == 403 and closed.json()["code"] == "paper_online_only"
    session = start(api, staff, assignment["id"], "tok-1", headers)
    assert api.get(f"/api/tests/{staff}/paper.pdf", headers=headers).status_code == 403
    submitted = api.post(f"/api/tests/{staff}/attempts", headers=headers, json={
        "assignment_id": assignment["id"], "student_name": "Asha", "answers": {}, "attempt_token": session["attempt_token"],
    })
    assert submitted.status_code == 200, submitted.text
    assert api.get(f"/api/tests/{staff}/paper.pdf", headers=headers).status_code == 200

    paper = _test(api, title="On paper")
    approve(api, paper)
    api.post(f"/api/tests/{paper}/assignments", json={"batch_id": 1, "due_date": DUE, "delivery_mode": "offline"})
    assert api.get(f"/api/tests/{paper}/paper.pdf", headers=headers).status_code == 200


def test_an_attempt_in_progress_is_found_before_start_on_another_device(api):
    own = _test(api, origin="student", student_key="asha")
    headers = student_headers("Asha", "asha")
    assert api.get(f"/api/tests/{own}/attempts/active", headers=headers).json() is None
    first = start(api, own, None, "device-one", headers)
    saved = api.put(f"/api/tests/{own}/attempts/device-one", headers=headers, json={"answers": {}})
    assert saved.status_code == 200, saved.text
    active = api.get(f"/api/tests/{own}/attempts/active", headers=headers)
    assert active.status_code == 200
    assert active.json()["attempt_token"] == first["attempt_token"] and active.json()["status"] == "in_progress"
    assert api.get(f"/api/tests/{own}/attempts/active").status_code == 403
    assert api.get(f"/api/tests/{own}/attempts/active", headers=student_headers("Ben", "ben")).status_code == 404
