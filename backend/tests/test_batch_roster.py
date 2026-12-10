"""Batch roster (GET / PUT /api/batches/{id}/students) and the assignment counts it drives."""
from __future__ import annotations

import pytest

import database
from tests.test_contract import check_interface
from tests.test_direct_assignments import assign, email_headers
from tests.test_practice_tests import api, approve, bank, start, student_headers  # noqa: F401

ROSTER = "/api/batches/1/students"


def put(client, students, batch_id=1):
    return client.put(f"/api/batches/{batch_id}/students", json={"students": students})


def test_roster_is_saved_normalised_and_replaced(bare_client):
    client = bare_client
    assert client.get(ROSTER).json() == []
    response = put(client, [
        {"name": "  Asha   Rao ", "email": " Asha@X.com "}, {"name": "Asha R", "email": "asha@x.com"},
        {"name": "Ben", "email": ""}, {"name": "ben"}, {"name": "Chitra", "roll_no": " r7 "},
    ])
    assert response.status_code == 200, response.text
    rows = response.json()
    for row in rows:
        check_interface(row, "BatchStudent")
    assert [(r["name"], r["email"], r["roll_no"]) for r in rows] == [
        ("Asha Rao", "asha@x.com", None), ("Ben", None, None), ("Chitra", None, "r7"),
    ]
    assert client.get(ROSTER).json() == rows
    replaced = put(client, [{"name": "Dev", "email": "dev@x.com"}]).json()
    assert [r["name"] for r in replaced] == ["Dev"] and client.get(ROSTER).json() == replaced
    assert put(client, []).json() == [] and client.get(ROSTER).json() == []


@pytest.mark.parametrize("students", [
    [{"name": "Asha", "email": "not-an-email"}], [{"name": "   "}], [{"email": "a@x.com"}],
    [{"name": "x" * 121}], [{"name": f"S{i}"} for i in range(501)],
])
def test_roster_validation(bare_client, students):
    response = put(bare_client, students)
    assert response.status_code == 422, response.text
    assert bare_client.get(ROSTER).json() == []


def test_roster_takes_500_students_and_404s_an_unknown_batch(bare_client):
    response = put(bare_client, [{"name": f"Student {i}"} for i in range(500)])
    assert response.status_code == 200 and len(response.json()) == 500
    for response in (bare_client.get("/api/batches/999/students"), put(bare_client, [], batch_id=999)):
        assert response.status_code == 404 and response.json()["code"] == "unknown_batch"


def test_batch_counts_use_the_roster_when_there_is_one(api):  # noqa: F811
    from tests.test_owner import add_sheet

    test = api.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    approve(api, test["id"])
    with database.SessionLocal() as db:
        add_sheet(db, batch_name=db.get(database.Batch, 1).name, student="Sheet Only", pct=60)
    row = api.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"}).json()
    assert row["eligible"] == 1 and row["not_started"] == ["Sheet Only"]  # no roster: today's rule

    put(api, [{"name": "Asha", "email": "asha@x.com"}, {"name": "Ben"}, {"name": "Chitra", "roll_no": "R7"}])
    rows = api.get(f"/api/tests/{test['id']}/assignments").json()
    assert rows[0]["eligible"] == 3 and rows[0]["not_started"] == ["Asha", "Ben", "Chitra"]
    start(api, test["id"], row["id"], "asha-start", student_headers())  # signed in as Asha (key "asha")
    with database.SessionLocal() as db:
        db.add(database.TestAttempt(test_id=test["id"], assignment_id=row["id"], student_name="Chitra", roll_no="r7",
                                    answers={}, score=0, max_score=4, correct=0, wrong=0, blank=1, per_section={}))
        db.commit()
    after = api.get(f"/api/tests/{test['id']}/assignments").json()[0]
    assert after["eligible"] == 3 and after["not_started"] == ["Ben"]

    put(api, [])  # cleared: back to the students of the batch's sheets
    assert api.get(f"/api/tests/{test['id']}/assignments").json()[0]["eligible"] == 1


def test_direct_assignments_ignore_the_batch_roster(api):  # noqa: F811
    put(api, [{"name": "Asha", "email": "asha@x.com"}, {"name": "Ben"}])
    test = api.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    approve(api, test["id"])
    response = assign(api, test["id"], ["asha@x.com", "zed@y.in"])
    assert response.status_code == 200, response.text
    row = response.json()
    assert row["eligible"] == 2 and row["not_started"] == ["asha@x.com", "zed@y.in"]
    start(api, test["id"], row["id"], "zed-start", email_headers("zed@y.in", key="zed", name="Zed"))
    assert api.get(f"/api/tests/{test['id']}/assignments").json()[0]["not_started"] == ["asha@x.com"]
