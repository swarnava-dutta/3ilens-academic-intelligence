from __future__ import annotations

import sqlite3

import pytest
from sqlalchemy import select

import database as d
from tests.test_contract import check_interface
from tests.test_owner import add_sheet


def test_branches_staff_and_batch_links(client, db_session):
    branch = client.post("/api/branches", json={"name": " Salt Lake ", "city": " Kolkata "})
    assert branch.status_code == 201, branch.text
    branch = branch.json()
    check_interface(branch, "BranchOut")
    assert branch == {"id": 1, "name": "Salt Lake", "city": "Kolkata", "batch_ids": [],
                      "faculty_count": 0, "student_count": 0}
    staff = client.post("/api/staff", json={"name": " Teacher ", "email": " TEACHER@X.COM ",
                                          "role": "faculty", "branch_id": branch["id"], "subjects": [" Biology "]})
    assert staff.status_code == 201, staff.text
    staff = staff.json()
    check_interface(staff, "StaffOut")
    assert (staff["email"], staff["subjects"], staff["branch_name"]) == ("teacher@x.com", ["Biology"], "Salt Lake")
    duplicate = client.post("/api/staff", json={"name": "Duplicate", "email": "Teacher@X.COM", "role": "faculty"})
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "staff_email_taken"
    batch = db_session.scalar(select(d.Batch).order_by(d.Batch.id))
    result = client.patch(f"/api/batches/{batch.id}", json={"branch_id": branch["id"], "faculty_id": staff["id"]})
    assert result.status_code == 200, result.text
    check_interface(result.json(), "Batch")
    assert result.json()["faculty_lead"] == "Teacher" and result.json()["branch_name"] == "Salt Lake"
    add_sheet(db_session, batch_name=batch.name, student="One student", pct=60)
    add_sheet(db_session, batch_name=batch.name, student="One student", pct=80)
    assert client.get("/api/branches").json()[0] == {**branch, "batch_ids": [batch.id],
                                                     "faculty_count": 1, "student_count": 1}
    assert client.get("/api/staff", params={"branch_id": branch["id"]}).json()[0]["batch_ids"] == [batch.id]
    assert client.patch(f"/api/staff/{staff['id']}", json={"name": "Renamed", "subjects": []}).json()["name"] == "Renamed"
    assert client.patch(f"/api/batches/{batch.id}", json={"faculty_lead": "Conflicting text"}).json()["faculty_lead"] == "Renamed"
    changed = client.patch(f"/api/branches/{branch['id']}", json={"city": "Delhi", "name": "Centre"})
    assert changed.status_code == 200 and changed.json()["city"] == "Delhi"
    assert client.patch(f"/api/batches/{batch.id}", json={"branch_id": None, "faculty_id": None}).json()["branch_name"] is None
    assert client.patch(f"/api/staff/{staff['id']}", json={"branch_id": None}).json()["branch_name"] is None
    assert client.patch(f"/api/staff/{staff['id']}", json={"email": " Fixed@X.com "}).json()["email"] == "fixed@x.com"
    other = client.post("/api/staff", json={"name": "Other", "email": "other@x.com"}).json()
    taken = client.patch(f"/api/staff/{other['id']}", json={"email": "FIXED@x.com"})
    assert taken.status_code == 409 and taken.json()["code"] == "staff_email_taken"
    assert client.patch(f"/api/staff/{other['id']}", json={"email": "bad"}).status_code == 422


def test_organisation_validates_institution_boundaries(client, db_session):
    other = d.Institution(name="Other institution")
    db_session.add(other)
    db_session.commit()
    branch = client.post("/api/branches", params={"institution_id": other.id},
                         json={"name": "Other", "city": "Kota"}).json()
    staff = client.post("/api/staff", params={"institution_id": other.id},
                        json={"name": "Other teacher", "email": "same@x.com", "branch_id": branch["id"]}).json()
    assert client.get("/api/branches").json() == [] and client.get("/api/staff").json() == []
    for path, body, code in [
        (f"/api/branches/{branch['id']}", {"name": "Hijack"}, "unknown_branch"),
        (f"/api/staff/{staff['id']}", {"name": "Hijack"}, "unknown_staff"),
        ("/api/batches/1", {"branch_id": branch["id"]}, "unknown_branch"),
        ("/api/batches/1", {"faculty_id": staff["id"]}, "unknown_staff"),
    ]:
        response = client.patch(path, json=body)
        assert response.status_code == 404 and response.json()["code"] == code
    assert client.post("/api/staff", json={"name": "Local", "email": "same@x.com"}).status_code == 201
    assert client.post("/api/staff", json={"name": "Local", "email": "new@x.com", "branch_id": branch["id"]}).status_code == 404
    assert client.get("/api/branches", params={"institution_id": 999}).status_code == 404
    assert client.get("/api/staff", params={"branch_id": 999}).status_code == 404
    direct = d.Staff(institution_id=other.id, name="Stored faculty", email=" STORED@X.COM ",
                     role="faculty", subjects=[])
    db_session.add(direct)
    db_session.commit()
    assert direct.email == "stored@x.com"


@pytest.mark.parametrize("path,body", [
    ("/api/branches", {"name": " ", "city": "Kota"}),
    ("/api/branches", {"name": "Centre", "city": " "}),
    ("/api/staff", {"name": "Teacher", "email": "bad"}),
    ("/api/staff", {"name": "Teacher", "email": "a@b.com", "role": "admin"}),
    ("/api/staff", {"name": "Teacher", "email": "a@b.com", "subjects": [""]}),
])
def test_organisation_rejects_invalid_fields(client, path, body):
    assert client.post(path, json=body).status_code == 422


def test_branch_staff_migration_is_idempotent(client, tmp_path):
    path = tmp_path / "legacy.db"
    with sqlite3.connect(path) as conn:
        conn.executescript("""
            CREATE TABLE institutions (id INTEGER PRIMARY KEY, name VARCHAR(200) NOT NULL);
            INSERT INTO institutions VALUES (1, 'Legacy');
            CREATE TABLE batches (id INTEGER PRIMARY KEY, name VARCHAR(100) NOT NULL,
                                  exam_type VARCHAR(100) NOT NULL, institution_id INTEGER NOT NULL);
            INSERT INTO batches VALUES (1, 'Legacy batch', 'NEET', 1);
            CREATE TABLE intervention_records (id INTEGER PRIMARY KEY);
            INSERT INTO intervention_records VALUES (7);
        """)
    engine = d._build_engine(f"sqlite:///{path.as_posix()}")
    try:
        d.Base.metadata.create_all(engine)
        added = d._ensure_columns(engine)
        assert {"batches.branch_id", "batches.faculty_id", "intervention_records.due_date",
                "intervention_records.status", "intervention_records.decision_note",
                "intervention_records.retest_test_id"} <= set(added)
        assert d._ensure_columns(engine) == []
        with engine.connect() as conn:
            assert conn.exec_driver_sql("SELECT name, branch_id, faculty_id FROM batches").one() == ("Legacy batch", None, None)
            assert conn.exec_driver_sql("SELECT status, due_date FROM intervention_records WHERE id = 7").one() == (None, None)
            assert conn.exec_driver_sql("SELECT count(*) FROM staff").scalar() == 0
    finally:
        engine.dispose()
