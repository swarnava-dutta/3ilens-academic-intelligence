from __future__ import annotations

from datetime import timedelta

import pytest

import database as d
import outcomes
from tests.test_contract import check_interface
from tests.test_owner import add_sheet


@pytest.fixture
def organisation(client, db_session):
    branches = [d.Branch(institution_id=1, name=name, city=city) for name, city in
                [("Salt Lake", "Kolkata"), ("Delhi Centre", "Delhi"), ("Empty", "Kota")]]
    db_session.add_all(branches)
    db_session.flush()
    first, second, empty = branches
    staff = [d.Staff(institution_id=1, branch_id=branch.id, name=name, email=email, role=role, subjects=["Biology"])
             for branch, name, email, role in [(first, "Teacher A", "a@x.com", "faculty"),
                                               (second, "Teacher B", "b@x.com", "faculty"),
                                               (first, "Idle teacher", "idle@x.com", "faculty"),
                                               (first, "Head", "head@x.com", "academic_head")]]
    db_session.add_all(staff)
    db_session.flush()
    batch = db_session.get(d.Batch, 1)
    batch.branch_id, batch.faculty_id, batch.faculty_lead = first.id, staff[0].id, staff[0].name
    other = d.Batch(name="Delhi batch", exam_type="NEET", institution_id=1, branch_id=second.id,
                    faculty_id=staff[1].id, faculty_lead=staff[1].name)
    legacy = d.Batch(name="Legacy batch", exam_type="NEET", institution_id=1, branch_id=second.id, faculty_lead="Free text")
    db_session.add_all([other, legacy])
    db_session.commit()
    baseline = add_sheet(db_session, batch_name=batch.name, student="One", pct=40, days_ago=9)
    current = add_sheet(db_session, batch_name=batch.name, student="One", pct=80, days_ago=2)
    add_sheet(db_session, batch_name=batch.name, student="Two", pct=30, days_ago=1)
    add_sheet(db_session, batch_name=batch.name, student="Held", pct=0, status=d.SubmissionStatus.HUMAN_REVIEW_REQUIRED)
    add_sheet(db_session, batch_name=batch.name, student="Failed", pct=0, status=d.SubmissionStatus.FAILED)
    other_baseline = add_sheet(db_session, batch_name=other.name, student="Three", pct=60, days_ago=8)
    other_current = add_sheet(db_session, batch_name=other.name, student="Three", pct=90, days_ago=1)
    add_sheet(db_session, batch_name=legacy.name, student="Four", pct=50, days_ago=1)
    private = add_sheet(db_session, batch_name=other.name, student="Private", pct=20)
    private.origin, private.shared_with_institute = "student", False
    for sub, teacher, hours in [(current, staff[0].name, 3), (other_current, staff[1].name, 7)]:
        sub.result.release_status = "RELEASED"
        sub.result.reviewed_by = teacher
        sub.result.reviewed_at = sub.result.created_at + timedelta(hours=hours)
    for sub, teacher in [(baseline, staff[0].name), (other_baseline, staff[1].name)]:
        db_session.add(outcomes.build_record(sub, topic="Ecology", kind="study_focus", action="Revise",
                                            applied_by=teacher, applied_at=sub.created_at + timedelta(hours=1),
                                            due_date="2026-12-20"))
    db_session.commit()
    return first.id, second.id, empty.id, batch.id, other.id


def test_owner_branch_and_faculty_statistics(client, organisation):
    first, second, empty, _batch, _other = organisation
    response = client.get("/api/owner/dashboard")
    assert response.status_code == 200, response.text
    body = response.json()
    check_interface(body, "OwnerDashboard")
    assert body["scope_branch_id"] is None
    rows = {r["id"]: r for r in body["branches"]}
    assert (rows[first]["batches"], rows[first]["faculty_count"], rows[first]["students"], rows[first]["graded"],
            rows[first]["avg_pct"], rows[first]["at_risk"], rows[first]["released"], rows[first]["release_pending"],
            rows[first]["median_release_hours"], rows[first]["interventions_improved"]) == (1, 2, 4, 2, 55, 1, 1, 2, 3, 1)
    assert (rows[second]["batches"], rows[second]["faculty_count"], rows[second]["students"], rows[second]["graded"],
            rows[second]["avg_pct"], rows[second]["at_risk"], rows[second]["median_release_hours"]) == (2, 1, 2, 2, 70, 1, 7)
    assert rows[empty]["students"] == rows[empty]["graded"] == rows[empty]["released"] == 0
    assert rows[empty]["avg_pct"] is rows[empty]["median_release_hours"] is rows[empty]["last_test_date"] is None
    faculty = {r["name"]: r for r in body["faculty_perf"]}
    assert set(faculty) == {"Teacher A", "Teacher B", "Idle teacher", "Head", "Free text"}
    assert faculty["Teacher A"]["staff_id"] is not None and faculty["Teacher A"]["avg_pct"] == 55
    assert faculty["Teacher A"]["interventions_logged"] == faculty["Teacher A"]["interventions_improved"] == 1
    assert faculty["Teacher A"]["last_active"] is not None
    assert faculty["Idle teacher"]["last_active"] is None and faculty["Idle teacher"]["avg_pct"] is None
    assert faculty["Free text"]["staff_id"] is None and faculty["Free text"]["branch_id"] == second
    assert body["delivery"] == {"reports_delivered": 2, "reports_pending": 4, "students_with_report": 2, "students_total": 6}
    assert all(r["student_name"] != "Private" for r in body["at_risk_students"])


def test_owner_branch_scope_keeps_all_comparisons_and_scopes_spend(client, db_session, organisation):
    first, second, empty, batch, other = organisation
    for bid, cost in [(batch, 2), (other, 8), (None, 20)]:
        db_session.add(d.ModelInvocation(institution_id=1, batch_id=bid, purpose="rubric_parse", provider="test",
                                        model_requested="test", cost_inr=cost))
    db_session.add(d.ModelInvocation(purpose="rubric_parse", provider="test", model_requested="test", cost_inr=50))
    db_session.commit()
    whole = client.get("/api/owner/dashboard").json()
    scoped_response = client.get("/api/owner/dashboard", params={"branch_id": first})
    assert scoped_response.status_code == 200, scoped_response.text
    scoped = scoped_response.json()
    check_interface(scoped, "OwnerDashboard")
    assert scoped["scope_branch_id"] == first and scoped["branches"] == whole["branches"]
    assert len(scoped["batches"]) == 1 and scoped["batches"][0]["batch"]["id"] == batch
    assert scoped["totals"]["students"] == 4 and scoped["totals"]["students_graded"] == 2
    assert scoped["totals"]["completed"] == 3 and scoped["totals"]["human_review"] == scoped["totals"]["failed"] == 1
    assert scoped["release"]["sheets_released"] == scoped["delivery"]["reports_delivered"] == 1
    assert scoped["interventions"]["records"] == 1 and scoped["spend"]["total_inr"] == 2
    assert scoped["spend"]["unlinked_inr"] == 0
    assert all(row["branch_id"] == first for row in scoped["faculty_perf"])
    assert all(row["batch_id"] == batch for row in scoped["at_risk_students"] + scoped["held_sheets"] + scoped["failed_sheets"])
    assert all(row["batch_id"] == batch for row in scoped["trend"])
    empty_body = client.get("/api/owner/dashboard", params={"branch_id": empty}).json()
    assert empty_body["totals"]["students"] == empty_body["interventions"]["records"] == 0
    assert empty_body["spend"]["total_inr"] == 0 and empty_body["branches"] == whole["branches"]
    assert client.get("/api/owner/dashboard", params={"branch_id": 999}).status_code == 404
    foreign = d.Institution(name="Other institution")
    db_session.add(foreign)
    db_session.commit()
    assert client.get("/api/owner/dashboard", params={"institution_id": foreign.id, "branch_id": second}).status_code == 404


def test_cohort_branch_scope_and_download_cards(client, db_session, organisation):
    import result_view
    from routers.outputs import _submissions

    first, second, empty, batch, other = organisation
    for branch, expected in [(first, {"One", "Two"}), (second, {"Three", "Four"}), (empty, set())]:
        response = client.get("/api/cohort", params={"branch_id": branch, "per_student": True})
        assert response.status_code == 200, response.text
        body = response.json()
        check_interface(body, "Cohort")
        assert {r["student_name"] for r in body["students_view"]} == expected
        assert body["interventions_logged"] == (0 if branch == empty else 1)
        cards = _submissions(db_session, branch_id=branch, batch_id=None, rubric_id=None,
                             urgency=None, topic=None, per_student=True)
        assert {s.student_name for s in cards if result_view.is_completed(s)} == expected
    assert client.get("/api/cohort", params={"branch_id": first}).json()["total_submissions"] == 5
    assert client.get("/api/cohort", params={"branch_id": first, "batch_id": other}).status_code == 422
    assert client.get("/api/cohort", params={"branch_id": 999}).status_code == 404


def test_cohort_branch_comparison_never_includes_other_branches(client, organisation):
    first, _second, _empty, batch, _other = organisation
    body = client.get("/api/cohort", params={"branch_id": first, "batch_id": batch,
                                            "test_id": 2, "per_student": True}).json()
    assert "batch_comparison" in body, body
    assert all(r["batch_id"] == batch for r in body["batch_comparison"])
