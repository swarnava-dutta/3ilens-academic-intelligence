from __future__ import annotations

from datetime import timedelta

import pytest

import database as d
import outcomes
from routers.outputs import _submissions
from tests.test_owner import add_sheet


@pytest.fixture
def branches(client, db_session):
    north = d.Branch(institution_id=1, name="North", city="Delhi")
    south = d.Branch(institution_id=1, name="South", city="Chennai")
    db_session.add_all([north, south])
    db_session.flush()
    first = db_session.get(d.Batch, 1)
    first.branch_id = north.id
    second = d.Batch(name="South batch", exam_type="NEET", institution_id=1, branch_id=south.id)
    db_session.add(second)
    db_session.commit()
    for batch, student, topic, change in [(first, "North student", "Ecology", 10),
                                           (second, "South student", "Mechanics", 30)]:
        baseline = add_sheet(db_session, batch_name=batch.name, student=student, pct=40,
                             topics={topic: 40}, days_ago=10)
        add_sheet(db_session, batch_name=batch.name, student=student, pct=40 + change,
                  topics={topic: 40 + change}, days_ago=1)
        db_session.add(outcomes.build_record(baseline, topic=topic, kind="study_focus", action="Revise",
                                            applied_by="Teacher", applied_at=baseline.created_at + timedelta(hours=1)))
    db_session.commit()
    return north.id, south.id, first.id, second.id


@pytest.mark.parametrize("endpoint", ["/api/students", "/api/students/roster", "/api/interventions",
                                     "/api/interventions/effectiveness"])
@pytest.mark.parametrize("scope", ["all", "north", "south", "matching", "outside", "unknown", "batch"])
def test_branch_and_batch_filters(client, branches, endpoint, scope):
    north, south, first, second = branches
    params = {
        "all": {}, "north": {"branch_id": north}, "south": {"branch_id": south},
        "matching": {"branch_id": north, "batch_id": first},
        "outside": {"branch_id": north, "batch_id": second},
        "unknown": {"branch_id": 99999}, "batch": {"batch_id": second},
    }[scope]
    names = {"North student", "South student"} if scope == "all" else (
        {"North student"} if scope in {"north", "matching"} else
        {"South student"} if scope in {"south", "batch"} else set()
    )
    response = client.get(endpoint, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    if endpoint == "/api/interventions/effectiveness":
        assert body["records"] == body["measured"] == len(names)
        assert body["pending"] == 0
        expected_change = 20 if scope == "all" else 10 if "North student" in names else 30 if names else None
        assert body["mean_change_treated"] == expected_change
        assert sum(row["n"] for row in body["by_kind"]) == len(names)
        assert sum(row["records"] for row in body["by_institution"]) == len(names)
    else:
        rows = body["rows"] if endpoint.endswith("/roster") else body
        assert {row["student_name"] for row in rows} == names
        if endpoint.endswith("/roster"):
            assert body["summary"]["students"] == len(names)
            assert body["summary"]["sheets"] == 2 * len(names)
            assert all(row["actions"]["count"] == 1 for row in rows)
            assert all(topic["tested"] == 1 for topic in body["topics"])
            assert {topic["topic"] for topic in body["topics"]} == {
                "Ecology" if name == "North student" else "Mechanics" for name in names
            }
        else:
            assert len(rows) == len(names) * (2 if endpoint == "/api/students" else 1)


def test_output_submission_helper_scopes_before_filters(db_session, branches):
    north, _south, first, second = branches
    for branch, batch, expected in [(None, None, {first, second}), (north, None, {first}),
                                    (north, first, {first}), (north, second, set()), (99999, None, set())]:
        rows = _submissions(db_session, branch_id=branch, batch_id=batch, rubric_id=None,
                            urgency=None, topic=None)
        assert {row.batch_id for row in rows} == expected
    assert _submissions(db_session, branch_id=north, batch_id=None, rubric_id=99999,
                        urgency=None, topic=None) == []
    assert outcomes.effectiveness(db_session, branch_id=north, batch_ids=[second])["records"] == 0


def test_roster_history_and_actions_do_not_cross_branches(client, db_session, branches):
    north, south, first, second = branches
    for batch, days, pct in [(first, 10, 40), (second, 5, 70), (first, 1, 80)]:
        sub = add_sheet(db_session, batch_name=db_session.get(d.Batch, batch).name,
                        student="Moving student", pct=pct, days_ago=days)
        db_session.add(outcomes.build_record(sub, topic="Ecology", kind="study_focus", action="Revise",
                                            applied_by="Teacher", applied_at=sub.created_at + timedelta(hours=1)))
    db_session.commit()
    for branch, expected in [(None, 3), (north, 2), (south, 1)]:
        response = client.get("/api/students/roster", params={} if branch is None else {"branch_id": branch})
        assert response.status_code == 200, response.text
        row = next(r for r in response.json()["rows"] if r["student_name"] == "Moving student")
        assert row["papers_count"] == row["actions"]["count"] == expected
        if branch == north:
            assert row["previous"]["pct"] == 40
        if branch == south:
            assert row["previous"] is None
            assert row["actions"]["last"]["outcome_status"] == "pending"
            records = client.get("/api/interventions", params={"branch_id": south, "student_ref": row["student_ref"]})
            assert records.status_code == 200, records.text
            assert records.json()[0]["outcome_status"] == "pending"


@pytest.mark.parametrize("endpoint", ["/api/submissions", "/api/whatif/options"])
def test_external_endpoints_without_branch(client, branches, endpoint):
    _north, _south, first, second = branches
    response = client.get(endpoint)
    assert response.status_code == 200, response.text
    body = response.json()
    if endpoint == "/api/submissions":
        assert {row["batch_id"] for row in body} == {first, second}
    else:
        assert {row["id"] for row in body["batches"]} == {first, second}
        assert {row["topic"] for row in body["topics"]} == {"Ecology", "Mechanics"}


@pytest.mark.parametrize("endpoint,needed_file", [("/api/submissions", "backend/main.py"),
                                                ("/api/whatif/options", "backend/whatif.py")])
@pytest.mark.parametrize("scope", ["north", "south", "outside"])
def test_external_endpoints_need_branch_scope(client, branches, endpoint, needed_file, scope, request):
    if endpoint == "/api/whatif/options":  # what-if is no longer on the owner pages; scoping it is parked
        request.node.add_marker(pytest.mark.xfail(strict=True, reason=f"Branch scope not applied in {needed_file}"))
    north, south, first, second = branches
    params = {"branch_id": south if scope == "south" else north}
    if scope == "outside":
        params["batch_id"] = second
    expected = set() if scope == "outside" else {second if scope == "south" else first}
    response = client.get(endpoint, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    if endpoint == "/api/submissions":
        assert {row["batch_id"] for row in body} == expected
    else:
        assert {row["id"] for row in body["batches"]} == expected
        assert {row["topic"] for row in body["topics"]} == (
            set() if not expected else {"Mechanics" if scope == "south" else "Ecology"}
        )


def test_tests_list_branch_filter_keeps_shared_tests(client, db_session, branches):
    north, south, first, second = branches
    made = {}
    for title in ("North paper", "South paper", "Shared paper"):
        test = d.PracticeTest(title=title, kind="practice", blueprint={"Physics": 1}, seed=1, qids=[])
        db_session.add(test)
        db_session.flush()
        made[title] = test.id
    db_session.add_all([d.TestAssignment(test_id=made["North paper"], batch_id=first, due_date="2026-12-20"),
                        d.TestAssignment(test_id=made["South paper"], batch_id=second, due_date="2026-12-20")])
    db_session.commit()

    def titles(query=""):
        return {row["title"]: [a["batch_id"] for a in row["assignments"]]
                for row in client.get(f"/api/tests{query}").json()}

    assert titles() == {"Shared paper": [], "South paper": [second], "North paper": [first]}
    assert titles(f"?branch_id={north}") == {"Shared paper": [], "North paper": [first]}
    assert titles(f"?branch_id={south}") == {"Shared paper": [], "South paper": [second]}
