"""Owner and branch student counts include a batch's roster (batch_students): the rostered students
plus the students of sheets no roster row matches. Scores and graded counts stay sheet-based."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

import database as d
from owner import student_count
from tests.test_owner import add_sheet


def put(client, batch_id, students):
    response = client.put(f"/api/batches/{batch_id}/students", json={"students": students})
    assert response.status_code == 200, response.text


def test_student_count_matches_by_email_else_name_or_roll():
    roster = [SimpleNamespace(name="Asha", email="asha@x.com", roll_no=None),
              SimpleNamespace(name="Asha", email="asha2@x.com", roll_no=None),
              SimpleNamespace(name="Chitra", email=None, roll_no="r7")]
    assert student_count(["a", "a", "b"]) == 2  # no roster: distinct sheet keys
    assert student_count([], roster) == 3  # two rostered Ashas with different emails are two students
    assert student_count(["asha", "asha@x.com", "asha2@x.com", "R7", "chitra", "zed"], roster) == 4


@pytest.fixture
def branch(client, db_session):
    branch = d.Branch(institution_id=1, name="Salt Lake", city="Kolkata")
    db_session.add(branch)
    db_session.flush()
    first = db_session.get(d.Batch, 1)
    first.branch_id = branch.id
    fresh = d.Batch(name="New batch", exam_type="NEET", institution_id=1, branch_id=branch.id)
    db_session.add(fresh)
    db_session.commit()
    add_sheet(db_session, batch_name=first.name, student="Asha", pct=40)
    add_sheet(db_session, batch_name=first.name, student="Chitra", pct=70).student_ref = "R7"
    add_sheet(db_session, batch_name=first.name, student="Sheet Only", pct=55)
    db_session.commit()
    return branch.id, fresh.id


def counts(client, branch_id):
    body = client.get("/api/owner/dashboard").json()
    scoped = client.get("/api/owner/dashboard", params={"branch_id": branch_id}).json()
    return {
        "batches": {row["batch"]["id"]: row["students"] for row in body["batches"]},
        "branch": next(b["students"] for b in body["branches"] if b["id"] == branch_id),
        "totals": body["totals"]["students"],
        "scoped": scoped["totals"]["students"],
        "delivery": body["delivery"]["students_total"],
        "branch_out": next(b["student_count"] for b in client.get("/api/branches").json() if b["id"] == branch_id),
    }


def scores(client):
    body = client.get("/api/owner/dashboard").json()
    return ({k: body["totals"][k] for k in ("students_graded", "average_pct", "submissions")}, body["urgency_counts"],
            [(r["students_graded"], r["average_pct"], r["urgency_counts"]) for r in body["batches"]],
            [(b["graded"], b["avg_pct"], b["at_risk"]) for b in body["branches"]])


def test_owner_and_branch_counts_add_rostered_students(client, branch):
    branch_id, fresh = branch
    before, before_scores = counts(client, branch_id), scores(client)
    assert before == {"batches": {1: 3, fresh: 0}, "branch": 3, "totals": 3, "scoped": 3, "delivery": 3, "branch_out": 3}

    put(client, fresh, [{"name": "Dev", "email": "dev@x.com"}, {"name": "Esha"}])  # a new batch: no sheets yet
    assert counts(client, branch_id) == {"batches": {1: 3, fresh: 2}, "branch": 5, "totals": 5, "scoped": 5,
                                         "delivery": 5, "branch_out": 5}

    # Asha matches her sheet by name, Chitra by roll number; Ben has no sheet; Sheet Only is not rostered.
    put(client, 1, [{"name": "Asha", "email": "asha@x.com"}, {"name": "Chitra", "roll_no": "r7"}, {"name": "Ben"}])
    assert counts(client, branch_id) == {"batches": {1: 4, fresh: 2}, "branch": 6, "totals": 6, "scoped": 6,
                                         "delivery": 6, "branch_out": 6}
    assert scores(client) == before_scores  # scores, graded and at-risk figures stay sheet-based

    put(client, 1, [])
    put(client, fresh, [])
    assert counts(client, branch_id) == before  # no roster: today's numbers exactly
