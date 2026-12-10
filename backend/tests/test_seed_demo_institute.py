"""Multi-branch seed checks use temporary databases, never the app's database."""
from __future__ import annotations

import json
import runpy
import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import database as models

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "seed_demo_institute.py"


@pytest.fixture
def seeder():
    return runpy.run_path(str(SCRIPT))


@pytest.fixture
def ready(seeder):
    try:
        seeder["require_models"]()
    except RuntimeError as error:
        pytest.skip(f"Worker B1 has not added the SPEC section 1 models yet: {error}")
    return seeder


def snapshot(path: Path):
    with sqlite3.connect(path) as db:
        tables = db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()
        return {name: db.execute(f'SELECT * FROM "{name}" ORDER BY rowid').fetchall() for (name,) in tables}


def run_seed(seeder, path, monkeypatch, capsys, *args):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{path.as_posix()}")
    assert seeder["main"](list(args)) == 0
    return json.loads(capsys.readouterr().out)


def test_counts_released_history_and_idempotency(ready, tmp_path, monkeypatch, capsys):
    path = tmp_path / "institute.db"
    first = run_seed(ready, path, monkeypatch, capsys)
    assert first == {"institutions": 1, "branches": 4, "staff": 8, "batches": 8, "batches_attached": 0,
                     "students": 64, "results": 196, "tests": 5, "rubrics": 4,
                     "assignments": 1, "attempts": 4, "interventions": 3}
    before = snapshot(path)
    assert all(value == 0 for value in run_seed(ready, path, monkeypatch, capsys).values())
    assert snapshot(path) == before  # Includes timestamps, JSON, releases and assignment deadlines.
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    try:
        with Session(engine) as db:
            import analytics
            import practice_tests
            import sittings

            branches = list(db.scalars(select(models.Branch)))
            assert len({branch.city for branch in branches}) == 3
            staff = list(db.scalars(select(models.Staff)))
            assert all(member.email == member.email.lower() and member.subjects for member in staff)
            batches = list(db.scalars(select(models.Batch)))
            assert all(sum(batch.branch_id == branch.id for batch in batches) == 2 for branch in branches)
            for batch in batches:
                assert batch.faculty_lead == db.get(models.Staff, batch.faculty_id).name
            subs = list(db.scalars(select(models.StudentSubmission)))
            assert len(subs) == 196 and all(sub.is_demo for sub in subs)
            assert all(sub.result.release_status == "RELEASED" and sub.result.reviewed_by for sub in subs)
            levels = {analytics.result_urgency(sub.result)[0] for sub in subs}
            assert {"at_risk", "on_track"} <= levels
            for batch in batches:
                roster = {sub.student_ref for sub in subs if sub.batch_id == batch.id}
                assert len(roster) == 8
            history = [sub for sub in subs if sub.student_name == "Aditi Sharma"]
            history.sort(key=lambda sub: sub.created_at)
            families = sittings.Families(db)
            assert sittings.comparable(history[0], history[1], families)
            assert sittings.comparable(history[1], history[2], families)
            assert history[2].result.total_score > history[0].result.total_score
            interventions = list(db.scalars(select(models.InterventionRecord)))
            assert all(record.is_demo and record.due_date and record.status for record in interventions)
            closed = next(record for record in interventions if record.status == "closed")
            import outcomes

            status, followup = outcomes.follow_up(db, closed)
            assert status == "improved" and followup
            assert closed.retest_test_id and closed.decision_note
            tests = list(db.scalars(select(models.PracticeTest)))
            draft = next(test for test in tests if test.status == "draft")
            assert len(practice_tests.questions(db, draft)) == 30
            assignment = db.scalar(select(models.TestAssignment))
            attempts = list(db.scalars(select(models.TestAttempt)))
            assert len(attempts) == 4 and all(attempt.assignment_id == assignment.id for attempt in attempts)
            submitted = {attempt.student_name for attempt in attempts}
            eligible = {sub.student_name for sub in subs if sub.batch_id == assignment.batch_id}
            assert len(eligible - submitted) == 4
    finally:
        engine.dispose()


def test_fresh_install_neet_a_is_led_by_the_faculty_account_and_old_names_are_renamed(
        ready, tmp_path, monkeypatch, capsys):
    """The Docker release: base seed, then this seed. Students seeded as "<first> Demo NN" are renamed in place."""
    import seed

    path = tmp_path / "fresh.db"
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    models.Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            seed.seed_base(db)
        first = run_seed(ready, path, monkeypatch, capsys)
        assert (first["staff"], first["batches"], first["batches_attached"], first["students"]) == (8, 7, 1, 64)
        with Session(engine) as db:
            neet_a = db.scalar(select(models.Batch).where(models.Batch.name == "NEET-A"))
            lead = db.get(models.Staff, neet_a.faculty_id)
            assert (lead.name, lead.email, neet_a.faculty_lead) == ("Dr. A. Rao (demo)", "faculty@3ilens.test", lead.name)
            assert neet_a.branch_id == lead.branch_id and db.get(models.Branch, lead.branch_id).name == "Salt Lake"
            batches = list(db.scalars(select(models.Batch)))
            assert {member.id for member in db.scalars(select(models.Staff))} == {b.faculty_id for b in batches}
            subs = list(db.scalars(select(models.StudentSubmission)))
            assert {sub.student_name for sub in subs if sub.batch_id == neet_a.id} == set(ready["STUDENTS"][0])
            assert len({sub.student_name for sub in subs}) == 64 and not any("Demo" in sub.student_name for sub in subs)
        seeded = snapshot(path)
        # Back to the older names (as an older seed left them), then a rerun renames them and adds nothing.
        with sqlite3.connect(path) as db:
            slots = [neet_a.id] + [row[0] for row in db.execute("SELECT id FROM batches WHERE id != ? ORDER BY id",
                                                                 (neet_a.id,))]
            for index, batch_id in enumerate(slots):
                for first_name, new in zip(ready["OLD_FIRST_NAMES"], ready["STUDENTS"][index]):
                    old = f"{first_name} Demo {index + 1:02d}"
                    old_ref, new_ref = ready["student_ref_for"](old), ready["student_ref_for"](new)
                    ids = "SELECT id FROM student_submissions WHERE batch_id = ? AND student_name = ?"
                    db.execute(f"UPDATE test_attempts SET student_name = ? WHERE submission_id IN ({ids})",
                               (old, batch_id, new))
                    db.execute(f"UPDATE intervention_records SET student_name = ?, student_ref = ? "
                               f"WHERE submission_id IN ({ids})", (old, old_ref, batch_id, new))
                    db.execute("UPDATE student_submissions SET student_name = ?, student_ref = ?, original_filename = "
                               "replace(original_filename, ?, ?) WHERE batch_id = ? AND student_name = ?",
                               (old, old_ref, f"_{new_ref}_", f"_{old_ref}_", batch_id, new))
            assert db.execute("SELECT count(*) FROM student_submissions WHERE student_name = 'Aditi Demo 01'"
                              ).fetchone()[0] == 4
        assert snapshot(path) != seeded
        assert all(value == 0 for value in run_seed(ready, path, monkeypatch, capsys).values())
        assert snapshot(path) == seeded
    finally:
        engine.dispose()


def test_dry_run_leaves_no_database_or_row_changes(ready, tmp_path, monkeypatch, capsys):
    path = tmp_path / "dry-run.db"
    expected = run_seed(ready, path, monkeypatch, capsys, "--dry-run")
    assert expected["results"] == 196 and not path.exists()
    assert run_seed(ready, path, monkeypatch, capsys) == expected
    before = snapshot(path)
    assert all(value == 0 for value in run_seed(ready, path, monkeypatch, capsys, "--dry-run").values())
    assert snapshot(path) == before


def test_existing_live_rows_untouched_and_demo_batch_attached(ready, tmp_path, monkeypatch, capsys):
    path = tmp_path / "existing.db"
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    models.Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            institution = models.Institution(name="Instit-42")
            db.add(institution)
            db.flush()
            live = models.Batch(name="Live batch", exam_type="Live paper", institution_id=institution.id,
                                faculty_lead="Existing teacher")
            demo = models.Batch(name="Existing demo batch", exam_type="Sample", institution_id=institution.id)
            empty = models.Batch(name="Empty batch", exam_type="Live", institution_id=institution.id)
            db.add_all([live, demo, empty])
            db.flush()
            rubric = models.Rubric(name="Existing key", version="v1", content={"questions": []}, total_marks=4)
            db.add(rubric)
            db.flush()
            for batch, is_demo in ((live, False), (demo, True)):
                sub = models.StudentSubmission(student_name=f"Existing {batch.name}", batch_id=batch.id,
                      rubric_id=rubric.id, original_filename="existing.pdf", mime_type="application/pdf",
                      is_demo=is_demo, status="COMPLETED")
                sub.result = models.EvaluationResult(total_score=3, total_marks=4, overall_mastery=75,
                     topic_mastery=[], question_evaluations=[], roi_recommendations=[], strengths_gaps={})
                db.add(sub)
            db.commit()
            live_id, demo_id, empty_id = live.id, demo.id, empty.id
        before = snapshot(path)
        preview = run_seed(ready, path, monkeypatch, capsys, "--dry-run")
        assert preview["batches_attached"] == 1 and preview["batches"] == 7
        assert snapshot(path) == before
        assert run_seed(ready, path, monkeypatch, capsys) == preview
        after = snapshot(path)
        for table, rows in before.items():
            preserved = [row for row in rows if table != "batches" or row[0] != demo_id]
            assert all(row in after[table] for row in preserved), table
        with Session(engine) as db:
            assert db.get(models.Batch, live_id).branch_id is None
            assert db.get(models.Batch, empty_id).branch_id is None
            demo = db.get(models.Batch, demo_id)
            assert demo.branch_id and demo.faculty_id and demo.faculty_lead
        seeded = snapshot(path)
        assert all(value == 0 for value in run_seed(ready, path, monkeypatch, capsys).values())
        assert snapshot(path) == seeded
    finally:
        engine.dispose()


def test_scoring_and_saved_paper_use_app_helpers(seeder, tmp_path):
    """The grading path can run while B1's new organisation models are pending."""
    engine = create_engine(f"sqlite:///{(tmp_path / 'scoring.db').as_posix()}")
    models.Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            institution = models.Institution(name="Scoring check")
            db.add(institution)
            db.flush()
            batch = models.Batch(name="Scoring demo", exam_type="Sample", institution_id=institution.id,
                                 faculty_lead="Demo faculty")
            db.add(batch)
            db.flush()
            now = models.utcnow()
            test = seeder["_paper"](db, "Scoring sample", now)
            rubric = seeder["_key"](db, test)
            assignment = models.TestAssignment(test_id=test.id, batch_id=batch.id, due_date="2027-01-01")
            db.add(assignment)
            db.flush()
            sub = seeder["_sheet"](db, batch, test, rubric, "Demo student", 18, now, assignment)
            db.flush()
            assert sub.result.total_score == 69 and sub.result.total_marks == 120
            assert len(sub.result.question_evaluations) == 30 and sub.result.topic_mastery
            assert sub.result.release_status == "RELEASED"
            attempt = db.scalar(select(models.TestAttempt))
            assert attempt.score == sub.result.total_score and (attempt.correct, attempt.wrong, attempt.blank) == (18, 3, 9)
            assert seeder["_sheet"](db, batch, test, rubric, "Demo student", 18, now, assignment).id == sub.id
    finally:
        engine.dispose()
