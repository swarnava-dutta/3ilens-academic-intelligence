"""Statement budgets for student reads, over isolated fixture databases."""
from __future__ import annotations

import json
import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import event, select

import analytics
import database as d
import patterns
import practice_tests
from tests.test_practice_tests import student_headers

NOW = datetime(2026, 12, 9, 9, tzinfo=timezone.utc)


@contextmanager
def statements():
    engine = d.get_engine()
    assert Path(engine.url.database).resolve() != Path(__file__).resolve().parents[1] / "3ilens.db"
    sql = []

    def count(_conn, _cursor, statement, _parameters, _context, _many):
        sql.append(statement)

    event.listen(engine, "before_cursor_execute", count)
    try:
        yield sql
    finally:
        event.remove(engine, "before_cursor_execute", count)


def measured(name, response, sql, budget):
    assert response.status_code == 200, response.text
    record = {"count": len(sql), "body": response.text, "sql": sql}
    destination = os.getenv("STUDENT_QUERY_SNAPSHOT")
    if destination:
        path = Path(destination)
        records = json.loads(path.read_text()) if path.exists() else {}
        records[name] = record
        path.write_text(json.dumps(records, indent=2), encoding="utf-8")
    baseline = os.getenv("STUDENT_QUERY_BASELINE")
    if baseline:
        assert response.text == json.loads(Path(baseline).read_text())[name]["body"]
    assert len(sql) <= budget, "\n".join(sql)


@pytest.fixture
def sheets(client, monkeypatch):
    monkeypatch.setattr(practice_tests, "now", lambda: NOW)
    monkeypatch.setattr(analytics, "ist_today", lambda: NOW.date())
    patterns._PEER_STATS.clear()
    with d.SessionLocal() as db:
        rubric = db.get(d.Rubric, client.test_rubric_id)
        ids = []
        for i in range(12):
            sub = d.StudentSubmission(
                student_name="Asha" if i < 6 else f"Peer {i}",
                student_ref=("asha" if i < 5 else None) if i < 6 else f"peer-{i}",
                original_filename=f"sheet-{i}.pdf", mime_type="application/pdf",
                batch_id=1, rubric_id=rubric.id, status="COMPLETED", ocr_confidence=.95,
                created_at=NOW - timedelta(days=12-i), updated_at=NOW,
                origin="student" if i == 2 else "staff", shared_with_institute=False,
            )
            sub.result = d.EvaluationResult(
                total_score=14+i/10, total_marks=20, overall_mastery=70,
                topic_mastery=[], roi_recommendations=[], strengths_gaps={"strengths": [], "gaps": []},
                question_evaluations=[{"question": q["question"], "topic": q["topic"],
                    "max_marks": q["max_marks"], "estimated_marks": 2.8, "student_answer": "A full answer",
                    "outcome": "CORRECT", "confidence": .95, "evidence": "Quoted answer",
                    "strengths": [], "gaps": []} for q in rubric.content["questions"]],
                created_at=sub.created_at, release_status="PROVISIONAL" if i == 3 else "RELEASED",
                rubric_id=rubric.id,
            )
            db.add(sub)
            db.flush()
            ids.append(sub.id)
        # Several invocations from older and current runs: costs use all, routing uses the latest run.
        for i, purpose in enumerate(("ocr", "evaluation", "consistency", "ocr", "evaluation")):
            db.add(d.ModelInvocation(submission_id=ids[4], purpose=purpose, provider="anthropic",
                model_requested="claude-sonnet-5-5", model_served="claude-sonnet-5-5",
                cost_inr=.5, created_at=NOW-timedelta(days=10-i), input_tokens=10, output_tokens=5))
        db.commit()
    return ids


def test_student_history_statement_budget(client, sheets):
    with statements() as sql:
        response = client.get("/api/me/history", headers=student_headers())
    measured("history", response, sql, 5)
    assert [row["submission_id"] for row in response.json()] == [sheets[i] for i in (0, 1, 2, 4, 5)]
    assert [row["current"] for row in response.json()] == [False]*4 + [True]


def test_student_result_statement_budget(client, sheets):
    with statements() as sql:
        response = client.get(f"/api/me/results/{sheets[4]}", headers=student_headers())
    measured("student_result", response, sql, 17)
    assert [row["submission_id"] for row in response.json()["history"]] == [sheets[i] for i in (0, 1, 2, 4, 5)]


def test_report_invocations_statement_budget(client, sheets):
    with statements() as sql:
        response = client.get(f"/api/results/{sheets[4]}")
    measured("report", response, sql, 17)
    assert sum("FROM model_invocations" in statement for statement in sql) == 1
    assert response.json()["cost"]["calls"] == 5
    assert response.json()["llm_routes"]
    with d.SessionLocal() as db:
        db.add(d.ModelInvocation(submission_id=sheets[4], purpose="evaluation", provider="anthropic",
            model_requested="claude-sonnet-5-5", model_served="claude-sonnet-5-5", created_at=NOW, cost_inr=.5))
        db.commit()
    with statements() as fresh_sql:
        fresh = client.get(f"/api/results/{sheets[4]}")
    assert fresh.status_code == 200 and fresh.json()["cost"]["calls"] == 6
    assert sum("FROM model_invocations" in statement for statement in fresh_sql) == 1


@pytest.mark.parametrize("student", [False, True])
def test_action_visibility_statement_budget(client, sheets, student):
    with d.SessionLocal() as db:
        for i in range(6):
            db.add(d.PlanAction(student_key="asha", title=f"Action {i}", kind="practice",
                submission_id=sheets[i], status="pending", pending_key=f"action-{i}", created_at=NOW))
        # Legacy duplicates must retain ordering and merge the newest linked report.
        db.add(d.PlanAction(student_key="asha", title="Action 0", kind="practice", submission_id=sheets[4],
            status="pending", pending_key="legacy-duplicate", reason="Keep this reason", created_at=NOW))
        db.add(d.PlanAction(student_key="asha", title="Unlinked", kind="review", created_at=NOW))
        db.commit()
    with statements() as sql:
        response = client.get("/api/students/asha/actions", headers=student_headers() if student else {})
    measured("student_actions" if student else "staff_actions", response, sql, 2)
    rows = response.json()
    assert len(rows) == (7 if student else 6)
    assert rows[0]["submission_id"] == sheets[4] and rows[0]["reason"] == "Keep this reason"


@pytest.fixture
def assignments(client, sheets):
    with d.SessionLocal() as db:
        for i in range(6):
            test = d.PracticeTest(title=f"Test {i}", kind="practice", blueprint={"Physics": 3},
                seed=i, qids=["saved-1", "saved-2", "saved-3", "deleted"], created_at=NOW,
                content_snapshot={"questions": [{"qid": f"saved-{n}", "section": "Physics",
                    "bonus": n == 3} for n in (1, 2, 3)]})
            db.add(test)
            db.flush()
            row = d.TestAssignment(test_id=test.id, batch_id=1, due_date="2026-12-20", max_attempts=3,
                result_visibility="immediate" if i == 1 else "after_release", created_at=NOW,
                delivery_mode="offline" if i == 5 else "online")
            db.add(row)
            db.flush()
            sheet = db.get(d.StudentSubmission, sheets[i])
            sheet.assignment_id, sheet.test_id = row.id, test.id
            session = d.TestAttemptSession(test_id=test.id, assignment_id=row.id, student_key="asha",
                student_name="Asha", attempt_token=f"session-{i}",
                status="in_progress" if i in (0, 2) else "submitted",
                started_at=NOW-timedelta(minutes=5), deadline_at=NOW+timedelta(minutes=5) if i == 0 else NOW-timedelta(minutes=3))
            db.add(session)
            db.flush()
            # The legacy attempt count uses the name/roll, independently of linked submission identity.
            for j in range(2):
                db.add(d.TestAttempt(test_id=test.id, assignment_id=row.id, student_name="Asha" if j == 0 else "Other",
                    answers={"saved-1": ["A"]}, score=4, max_score=12, correct=1, wrong=0, blank=2,
                    per_section={}, submission_id=sheet.id, session_id=None if j == 0 else session.id,
                    submitted_at=NOW, attempt_token=f"attempt-{i}-{j}"))
        db.commit()


def test_assignments_statement_budget(client, assignments):
    with statements() as sql:
        response = client.get("/api/assignments", headers=student_headers())
    measured("assignments", response, sql, 7)
    rows = response.json()
    assert len(rows) == 6
    assert [row["attempts_used"] for row in rows] == [1, 2, 2, 2, 2, 2]
    assert rows[0]["access"] == "in_progress" and rows[5]["access"] == "offline"
    assert all(not row["attempt"]["partial_attempt"] for row in rows)


def test_assignments_with_an_email_statement_budget(client, assignments):
    with d.SessionLocal() as db:
        test = db.scalar(select(d.PracticeTest).order_by(d.PracticeTest.id))
        direct = d.TestAssignment(test_id=test.id, batch_id=None, due_date="2026-12-20", created_at=NOW)
        db.add(direct)
        db.flush()
        db.add(d.TestAssignmentRecipient(assignment_id=direct.id, email="asha@example.com"))
        db.commit()
        assignment_id = direct.id
    with statements() as sql:
        response = client.get("/api/assignments", headers={
            **student_headers(), "X-3iLens-Student-Email": "asha%40example.com",
        })
    measured("assignments with email", response, sql, 7)
    rows = response.json()
    assert len(rows) == 7
    assert [row["attempts_used"] for row in rows[:6]] == [1, 2, 2, 2, 2, 2]
    assert next(row for row in rows if row["assignment_id"] == assignment_id)["target"] == "students"
    assert all("student_emails" not in row for row in rows)


def test_batch_median_repeated_request_reads(client, sheets):
    from fastapi import FastAPI, Depends
    from fastapi.testclient import TestClient

    app = FastAPI()

    @app.get("/medians")
    def medians(db=Depends(d.get_db)):
        subs = list(db.scalars(select(d.StudentSubmission).where(d.StudentSubmission.id.in_(sheets[:3]))))
        memo = {}
        return [analytics.batch_median_marks(db, sub, memo=memo) for sub in subs]

    with TestClient(app) as api:
        with statements() as sql:
            response = api.get("/medians")
        measured("medians", response, sql, 4)
        assert response.json() == [14.65, 14.65, None]
        peer_sql = [statement for statement in sql if "JOIN student_submissions" in statement]
        assert len(peer_sql) == 1
        projection = peer_sql[0].split("\nFROM")[0]
        assert "evaluation_results.question_evaluations" in projection
        assert "evaluation_results.topic_mastery" not in projection
        assert "student_submissions.processing_log" not in projection
        with d.SessionLocal() as db:
            for sub in db.scalars(select(d.StudentSubmission).where(d.StudentSubmission.id.in_(sheets[6:]))):
                sub.result.total_score += 100
            db.commit()
        assert api.get("/medians").json() == [114.65, 114.65, None]


def test_history_batches_assignment_visibility(client, assignments, sheets):
    with statements() as sql:
        response = client.get("/api/me/history", headers=student_headers())
    assert response.status_code == 200
    assert len(sql) == 6
    assert [row["submission_id"] for row in response.json()] == [sheets[i] for i in (0, 1, 2, 4, 5)]


def test_report_extensions_keep_their_guards(client, sheets, monkeypatch):
    import llm_route

    monkeypatch.setattr(llm_route, "result_extras", lambda *args, **kwargs: {"llm_routes": [{"stage": "invalid"}]})
    response = client.get(f"/api/results/{sheets[4]}")
    assert response.status_code == 200
    assert response.json()["llm_routes"] == []
    assert response.json()["cost"]["calls"] == 5


def test_voice_mapping_costs_and_routes_share_invocations(client, sheets):
    with d.SessionLocal() as db:
        db.get(d.StudentSubmission, sheets[4]).input_kind = "voice"
        db.add(d.ModelInvocation(submission_id=sheets[4], purpose="voice_mapping", provider="anthropic",
            model_requested="claude-sonnet-5-5", created_at=NOW, cost_inr=.5))
        db.commit()
    with statements() as sql:
        response = client.get(f"/api/results/{sheets[4]}")
    assert response.status_code == 200
    assert "Claude transcript mapping" in response.json()["extraction"]["ocr_adapter"]
    assert response.json()["cost"]["calls"] == 6
    assert sum("FROM model_invocations" in statement for statement in sql) == 1


def test_stored_cost_report_keeps_the_latest_run_query(client, sheets):
    with d.SessionLocal() as db:
        result = db.get(d.StudentSubmission, sheets[4]).result
        result.llm_cost_inr, result.cost_breakdown = 2.5, {"calls": 5}
        db.commit()
    with statements() as sql:
        response = client.get(f"/api/results/{sheets[4]}")
    assert response.status_code == 200
    invocation_queries = [statement for statement in sql if "FROM model_invocations" in statement]
    assert len(invocation_queries) == 1 and "model_invocations.created_at >=" in invocation_queries[0]


@pytest.mark.parametrize("snapshot", [None, [], {}, {"questions": [
    {"qid": "current", "bonus": False}, {"qid": "deleted", "section": "Physics", "bonus": True},
    {"qid": "saved-only", "section": "Physics"},
]}])
def test_assignment_metadata_matches_loaded_questions(client, snapshot):
    from routers import test_routes

    with d.SessionLocal() as db:
        paper = d.BankPaper(slug="metadata", title="Metadata", year=2026, language="en", exam="neet",
            file_sha256="0"*64, source_name="fixture", source_url="https://example.com/fixture.pdf")
        db.add(paper)
        db.flush()
        db.add_all([d.BankQuestion(paper_id=paper.id, qid=qid, number=i, section="Physics", subject="Physics",
            question_text="Question", options=["A", "B", "C", "D"], answer=["A"], bonus=bonus,
            image_path="", content_hash=qid)
            for i, (qid, bonus) in enumerate((("current", True), ("bank-only", False)), 1)])
        db.commit()
        test = d.PracticeTest(title="Snapshot", kind="practice", seed=1, blueprint={},
            qids=["current", "bank-only", "deleted", "saved-only", "current"], content_snapshot=snapshot)
        bonuses = dict(db.execute(select(d.BankQuestion.qid, d.BankQuestion.bonus)).all())
        assert test_routes._scorable_qids(test, bonuses) == [q.qid for q in practice_tests.questions(db, test) if not q.bonus]
