from __future__ import annotations

import database as d
from tests.test_contract import check_interface
from tests.test_owner import add_sheet


def test_intervention_deadline_status_decision_and_retest(client, db_session):
    batch = db_session.get(d.Batch, 1)
    sheet = add_sheet(db_session, batch_name=batch.name, student="Student", pct=40)
    response = client.post("/api/interventions", json={"submission_id": sheet.id, "topic": "Ecology",
                                                      "kind": "study_focus", "action": "Revise",
                                                      "applied_by": "Teacher", "due_date": "2026-12-20"})
    assert response.status_code == 201, response.text
    row = response.json()
    check_interface(row, "InterventionRecord")
    assert row["due_date"] == "2026-12-20" and row["status"] == "assigned"
    path = f"/api/interventions/{row['id']}"
    for note in (None, " "):
        response = client.patch(path, json={"status": "closed", "decision_note": note})
        assert response.status_code == 422 and response.json()["code"] == "decision_note_required"
    assert client.patch(path, json={"status": "unknown"}).status_code == 422
    assert client.patch(path, json={"due_date": "2026-99-10"}).status_code == 422
    assert client.patch(path, json={"retest_test_id": 999}).status_code == 404
    test = d.PracticeTest(title="Retest", kind="practice", blueprint={"Biology": 1}, seed=1, qids=[], origin="staff")
    db_session.add(test)
    db_session.commit()
    for status in ("retest_assigned", "continue", "revised"):
        response = client.patch(path, json={"status": status, "due_date": "2026-12-22", "retest_test_id": test.id})
        assert response.status_code == 200, response.text
        check_interface(response.json(), "InterventionRecord")
        assert response.json()["status"] == status and response.json()["retest_test_id"] == test.id
    closed = client.patch(path, json={"status": "closed", "decision_note": " Improved after review. "}).json()
    assert closed["decision_note"] == "Improved after review." and closed["status"] == "closed"
    assert client.patch(path, json={"decision_note": None}).status_code == 422
    cleared = client.patch(path, json={"status": "assigned", "due_date": None, "retest_test_id": None}).json()
    assert cleared["due_date"] is cleared["retest_test_id"] is None
    assert client.get("/api/interventions").json()[0] == cleared
    assert client.patch("/api/interventions/999", json={"status": "continue"}).status_code == 404


def test_legacy_intervention_defaults_and_private_records(client, db_session):
    import outcomes

    batch = db_session.get(d.Batch, 1)
    sheet = add_sheet(db_session, batch_name=batch.name, student="Legacy", pct=40)
    row = outcomes.build_record(sheet, topic="Ecology", kind="study_focus", action="Revise", applied_by="Teacher")
    db_session.add(row)
    db_session.commit()
    assert client.get("/api/interventions").json()[0]["status"] == "assigned"
    sheet.origin, sheet.shared_with_institute = "student", False
    db_session.commit()
    assert client.patch(f"/api/interventions/{row.id}", json={"status": "continue"}).status_code == 404
