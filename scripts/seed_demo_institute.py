"""Idempotent multi-branch demo. Run from anywhere; DATABASE_URL selects the database.

--dry-run seeds an in-memory copy and prints only the counts that would be added.
Existing batches are attached only when all their submissions are demo records.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

BACKEND = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

# This local seed needs no credentials or project configuration file.
with patch("dotenv.dotenv_values", return_value={}), patch("dotenv.load_dotenv", return_value=False):
    import config  # noqa: F401,E402

from sqlalchemy import create_engine, func, select, update  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

import database as models  # noqa: E402
import insights  # noqa: E402
import outcomes  # noqa: E402
import practice_tests  # noqa: E402
from ai_schemas import EvaluationOutput, OcrAnswer  # noqa: E402
from hashing import sha256_json, student_ref_for  # noqa: E402
from results_store import build_evaluation_result  # noqa: E402
from rubric_store import create_rubric  # noqa: E402
from schemas import ReportPayload, RubricContentIn  # noqa: E402

BRANCHES = (("Salt Lake", "Kolkata"), ("Park Street", "Kolkata"),
            ("Rajendra Nagar", "Delhi"), ("Kota Centre", "Kota"))
FACULTY = ("Ananya Sen", "Arjun Roy", "Meera Das", "Rohan Bose",
           "Priya Sharma", "Kabir Singh", "Neha Jain", "Vivek Mehta")
# The faculty demo account (frontend/src/lib/auth/accounts.ts). It leads NEET-A in place of FACULTY[0] when the
# demo fills a fresh install's empty NEET-A, so the faculty sign-in opens on its own batch.
DEMO_FACULTY = "Dr. A. Rao (demo)"
# Eight students per demo batch, in batch order. The first is the improving student the release signs in as.
STUDENTS = (
    ("Aditi Sharma", "Ishaan Verma", "Kavya Mukherjee", "Rehan Ahmed",
     "Sneha Basu", "Tanvi Agarwal", "Varun Saha", "Zoya Khan"),
    ("Ankita Dutta", "Sayan Chakraborty", "Rupsa Mitra", "Arnab Ghosh",
     "Debolina Roy", "Soham Pal", "Moumita Sarkar", "Ritwik Banerjee"),
    ("Shreya Halder", "Aniket Majumdar", "Payel Biswas", "Imran Hussain",
     "Tiyasha Ganguly", "Subhojit Das", "Nandini Paul", "Aritra Mondal"),
    ("Priyanka Nandi", "Sourav Dey", "Ishani Chowdhury", "Farhaan Siddiqui",
     "Riddhima Kar", "Abhishek Jana", "Sohini Bhowmik", "Rajdeep Sinha"),
    ("Simran Kaur", "Harshit Arora", "Muskan Gupta", "Yash Chaudhary",
     "Pallavi Tiwari", "Manav Khanna", "Ritika Saxena", "Dhruv Bhatia"),
    ("Khushi Aggarwal", "Aryan Sethi", "Nikita Yadav", "Sahil Rana",
     "Mehak Gill", "Kartik Dhawan", "Jasleen Bedi", "Parth Goel"),
    ("Prachi Meena", "Lakshya Rathore", "Divya Choudhary", "Raghav Maheshwari",
     "Anjali Soni", "Mohit Jangid", "Shruti Vyas", "Utkarsh Pandey"),
    ("Bhavya Purohit", "Siddharth Rajput", "Tanya Mathur", "Ayush Srivastava",
     "Komal Shekhawat", "Deepak Saini", "Nisha Bairwa", "Vedant Mishra"),
)
OLD_FIRST_NAMES = ("Aditi", "Ishaan", "Kavya", "Rehan", "Sneha", "Tanvi", "Varun", "Zoya")  # "<first> Demo NN"
TOPICS = (("Genetics", "Biology"), ("Ecology", "Biology"), ("Mechanics", "Physics"),
          ("Electrostatics", "Physics"), ("Chemical Bonding", "Chemistry"))
PREFIX = "Institute demo"  # older seeds used this name prefix
LEGACY_BATCHES = (("NEET-A", "Salt Lake", "faculty@3ilens.test"),
                  ("NEET-B", "Park Street", "s.iyer.sample@example.invalid"),
                  ("NEET-C (sample)", "Rajendra Nagar", "k.menon.sample@example.invalid"))


def require_models() -> None:
    required = {"Branch": ("institution_id", "name", "city"),
                "Staff": ("institution_id", "branch_id", "name", "email", "role", "subjects"),
                "Batch": ("branch_id", "faculty_id"),
                "InterventionRecord": ("due_date", "status", "decision_note", "retest_test_id")}
    missing = [f"{name}.{field}" for name, fields in required.items() for field in fields
               if not hasattr(getattr(models, name, None), field)]
    if missing:
        raise RuntimeError("SPEC section 1 models are not ready: " + ", ".join(missing))


def _paper(db: Session, title: str, created_at, *, draft: bool = False, approver: str = FACULTY[0]):
    test = db.scalar(select(models.PracticeTest).where(models.PracticeTest.title == title))
    if test is not None:
        return test
    questions = []
    for number in range(1, 31):
        topic, subject = TOPICS[(number - 1) % len(TOPICS)]
        questions.append({"qid": f"institute-demo-{number}", "number": number,
                          "section": subject, "subject": subject, "chapter": topic, "topic": topic,
                          "question_text": f"{topic}: choose the correct statement (sample {number}).",
                          "options": ["Correct statement", "Common misconception", "Unrelated statement", "None"],
                          "answer": ["A"], "bonus": False, "difficulty": "medium"})
    snapshot = {"questions": questions}
    test = models.PracticeTest(title=title, kind="practice", blueprint={"Biology": 12, "Physics": 12,
                              "Chemistry": 6}, filters={}, seed=42, qids=[q["qid"] for q in questions],
                              created_at=created_at, origin="staff", objective="practice" if draft else "reassessment",
                              status="draft" if draft else "approved", delivery_format="online",
                              approved_by=None if draft else approver,
                              approved_at=None if draft else created_at, content_snapshot=snapshot,
                              content_hash=sha256_json(snapshot))
    if hasattr(models.PracticeTest, "is_demo"):
        test.is_demo = True
    db.add(test)
    db.flush()
    return test


def _key(db: Session, test, parent=None):
    name = f"{test.title} (test {test.id})"
    rubric = db.scalar(select(models.Rubric).where(models.Rubric.name == name))
    if rubric is not None:
        return rubric
    questions = [{"question": q["number"], "topic": q["topic"], "subject": q["subject"],
                  "chapter": q["chapter"], "max_marks": 4, "question_type": "mcq",
                  "prompt": q["question_text"], "options": q["options"], "correct_option": "A",
                  "grading_criteria": ["4 marks: correct option"], "effort_hours": 1}
                 for q in test.content_snapshot["questions"]]
    rubric = create_rubric(db, RubricContentIn.model_validate({"name": name, "subject": "NEET",
                           "paper_code": str(test.id), "questions": questions,
                           "marking_policy": {"partial_credit": "all_or_nothing", "negative_marks": 1,
                                              "scheme_name": "+4 / -1"}}), parent=parent,
                           status=models.RubricStatus.FACULTY_APPROVED, version="v1",
                           change_note="Synthetic institute demo assessment.")
    rubric.source = "saved_test"
    rubric.created_at = test.created_at
    if hasattr(models.Rubric, "is_demo"):
        rubric.is_demo = True
    return rubric


def _sheet(db: Session, batch, test, rubric, name: str, correct: int, created_at, assignment=None):
    filename = f"institute_demo_{batch.id}_{student_ref_for(name)}_{test.id}.pdf"
    sub = db.scalar(select(models.StudentSubmission).where(models.StudentSubmission.batch_id == batch.id,
                    models.StudentSubmission.original_filename == filename))
    if sub is not None:
        if not sub.is_demo:
            raise RuntimeError(f"Demo filename belongs to a non-demo submission: {filename}")
        return sub
    marked = {q["qid"]: ["A" if i < correct else "B"]
              for i, q in enumerate(test.content_snapshot["questions"]) if i < min(30, max(15, correct + 3))}
    answers = [OcrAnswer(question=i, answer=marked[qid][0], confidence=0.99, pages=[1])
               for i, qid in enumerate(test.qids, 1) if qid in marked]
    report = insights.build_evaluation_report(rubric.content, answers,
                    EvaluationOutput(evaluations=[], overall_strengths=[], overall_gaps=[]))
    ReportPayload.model_validate(report)
    sub = models.StudentSubmission(student_name=name, student_ref=student_ref_for(name),
            batch_id=batch.id, rubric_id=rubric.id, test_id=test.id,
            assignment_id=assignment.id if assignment else None, origin="staff", is_demo=True,
            file_path="", original_filename=filename, mime_type="application/pdf",
            status=models.SubmissionStatus.COMPLETED, current_step="Completed", ocr_confidence=0.99,
            created_at=created_at, updated_at=created_at + timedelta(minutes=2),
            started_at=created_at, completed_at=created_at + timedelta(minutes=2),
            processing_log=[{"step": "Persistence", "message": "Synthetic institute demo result.",
                             "timestamp": models.utc_iso(created_at)}])
    sub.result = build_evaluation_result(report, rubric=rubric, created_at=sub.completed_at)
    sub.result.release_status = models.ReleaseStatus.RELEASED
    sub.result.reviewed_by = batch.faculty_lead
    sub.result.reviewed_at = created_at + timedelta(hours=1 + batch.id % 4)
    sub.result.review_note = "Synthetic demo faculty sign-off."
    db.add(sub)
    db.flush()
    if assignment is not None:
        score = practice_tests.score(practice_tests.questions(db, test), marked)
        attempt = models.TestAttempt(test_id=test.id, assignment_id=assignment.id, student_name=name,
                                    answers=marked, submission_id=sub.id, submitted_at=created_at, **score)
        if hasattr(models.TestAttempt, "is_demo"):
            attempt.is_demo = True
        db.add(attempt)
    return sub


def _demo_flags(db: Session, batch) -> list[bool]:
    return list(db.scalars(select(models.StudentSubmission.is_demo)
                           .where(models.StudentSubmission.batch_id == batch.id)))


def _rename_old_students(db: Session, batches) -> None:
    """Older seeds named students "<first> Demo NN". Rename those demo rows in place (name, ref, the ref in the
    sheet filename, the online attempt and interventions), so a rerun finds them and adds no duplicates."""
    sub = models.StudentSubmission
    for index, batch in enumerate(batches):
        for first, new in zip(OLD_FIRST_NAMES, STUDENTS[index]):
            old = f"{first} Demo {index + 1:02d}"
            old_ref, new_ref = student_ref_for(old), student_ref_for(new)
            ids = select(sub.id).where(sub.is_demo.is_(True), sub.batch_id == batch.id, sub.student_name == old)
            for statement in (
                update(models.TestAttempt).where(models.TestAttempt.submission_id.in_(ids)).values(student_name=new),
                update(models.InterventionRecord).where(models.InterventionRecord.is_demo.is_(True),
                       models.InterventionRecord.submission_id.in_(ids)).values(student_name=new, student_ref=new_ref),
                update(sub).where(sub.id.in_(ids)).values(student_name=new, student_ref=new_ref,
                       updated_at=sub.updated_at,
                       original_filename=func.replace(sub.original_filename, f"_{old_ref}_", f"_{new_ref}_")),
            ):
                db.execute(statement.execution_options(synchronize_session=False))


def seed_demo_institute(db: Session) -> dict[str, int]:
    """Add the demo in the caller's transaction; never commit or delete existing rows."""
    require_models()
    tables = {"institutions": models.Institution, "branches": models.Branch, "staff": models.Staff,
              "batches": models.Batch, "rubrics": models.Rubric, "tests": models.PracticeTest,
              "results": models.EvaluationResult, "assignments": models.TestAssignment,
              "attempts": models.TestAttempt, "interventions": models.InterventionRecord}
    before = {name: db.scalar(select(func.count()).select_from(model)) for name, model in tables.items()}
    student_count = db.scalar(select(func.count(func.distinct(models.StudentSubmission.student_ref)))
                              .where(models.StudentSubmission.is_demo.is_(True)))
    now = models.utcnow().replace(microsecond=0)
    # The demo joins the existing institute (the first one), whatever it is called.
    institution = db.scalar(select(models.Institution).order_by(models.Institution.id))
    if institution is None:
        institution = models.Institution(name="Demo coaching institute")
        if hasattr(models.Institution, "is_demo"):
            institution.is_demo = True
        db.add(institution)
        db.flush()
    branches, staff = [], []
    for name, city in BRANCHES:
        branch = db.scalar(select(models.Branch).where(models.Branch.institution_id == institution.id,
                                                      models.Branch.name == name))
        if branch is None:
            branch = models.Branch(institution_id=institution.id, name=name, city=city)
            if hasattr(models.Branch, "is_demo"):
                branch.is_demo = True
            db.add(branch)
            db.flush()
        branches.append(branch)
    # An empty, unattached NEET-A is a fresh install (the Docker release). Every demo sign-in opens on that batch,
    # so it takes the first demo batch's students and the faculty demo account leads it. A rerun recognises it by
    # that lead and its demo-only sheets.
    neet_a = db.scalar(select(models.Batch).where(models.Batch.institution_id == institution.id,
                       models.Batch.name == LEGACY_BATCHES[0][0]).order_by(models.Batch.id))
    account = db.scalar(select(models.Staff).where(models.Staff.institution_id == institution.id,
                        models.Staff.email == LEGACY_BATCHES[0][2]))
    account_leads = False
    if neet_a is not None:
        flags = _demo_flags(db, neet_a)
        account_leads = ((not flags and neet_a.branch_id is None)
                         or (account is not None and neet_a.faculty_id == account.id and bool(flags) and all(flags)))
    for index, name in enumerate(FACULTY):
        email = f"institute.demo.faculty{index + 1}@example.invalid"
        if index == 0 and account_leads:
            name, email = DEMO_FACULTY, LEGACY_BATCHES[0][2]
        member = db.scalar(select(models.Staff).where(models.Staff.institution_id == institution.id,
                                                     models.Staff.email == email))
        if member is None:
            member = models.Staff(institution_id=institution.id, branch_id=branches[index // 2].id,
                                  name=name, email=email, role="faculty",
                                  subjects=["Biology", "Chemistry"] if index % 2 == 0 else ["Physics"])
            if hasattr(models.Staff, "is_demo"):
                member.is_demo = True
            db.add(member)
            db.flush()
        staff.append(member)
    # An empty batch has no evidence it is a demo; a mixed batch must remain untouched. The one exception is
    # the fresh install's NEET-A above, which goes first.
    candidates = []
    for batch in db.scalars(select(models.Batch).where(models.Batch.institution_id == institution.id)
                            .order_by(models.Batch.id)):
        flags = _demo_flags(db, batch)
        fresh_legacy = not flags and batch.name == LEGACY_BATCHES[0][0]
        if (fresh_legacy or (flags and all(flags))) and batch.branch_id is None:
            candidates.insert(0 if fresh_legacy else len(candidates), batch)
    batches, attached = [], 0
    for index in range(8):
        branch, member = branches[index // 2], staff[index]
        name = f"{branch.name} NEET {'AB'[index % 2]}"
        batch = db.scalar(select(models.Batch).where(models.Batch.institution_id == institution.id,
                         models.Batch.name == name))
        if batch is None:
            batch = db.scalar(select(models.Batch).where(models.Batch.branch_id == branch.id,
                              models.Batch.faculty_id == member.id).order_by(models.Batch.id))
            if batch is not None:
                flags = _demo_flags(db, batch)
                if not flags or not all(flags):
                    batch = None
        if batch is None and candidates:
            batch = candidates.pop(0)
            batch.branch_id, batch.faculty_id, batch.faculty_lead = branch.id, member.id, member.name
            attached += 1
        if batch is None:
            batch = models.Batch(name=name, exam_type="Demo mocks", exam="NEET", institution_id=institution.id,
                                 branch_id=branch.id, faculty_id=member.id, faculty_lead=member.name)
            if hasattr(models.Batch, "is_demo"):
                batch.is_demo = True
            db.add(batch)
            db.flush()
        batches.append(batch)
    # The original batches join a branch too, so branch totals cover every batch. Only an unattached
    # batch is changed, and only its branch and faculty link.
    for batch_name, branch_name, lead_email in LEGACY_BATCHES:
        batch = db.scalar(select(models.Batch).where(models.Batch.institution_id == institution.id,
                                                    models.Batch.name == batch_name))
        if batch is None or batch.branch_id is not None:
            continue
        branch = next(b for b in branches if b.name == branch_name)
        lead = db.scalar(select(models.Staff).where(models.Staff.institution_id == institution.id,
                                                   models.Staff.email == lead_email))
        if lead is None and batch.faculty_lead:
            lead = models.Staff(institution_id=institution.id, branch_id=branch.id, name=batch.faculty_lead,
                                email=lead_email, role="faculty", subjects=["Physics", "Chemistry", "Biology"])
            db.add(lead)
            db.flush()
        batch.branch_id = branch.id
        if lead is not None:
            batch.faculty_id = lead.id
        attached += 1
    _rename_old_students(db, batches)
    tests, keys = [], []
    for index, days in enumerate((24, 14, 4), 1):
        test = _paper(db, f"NEET Grand Mock {index}", now - timedelta(days=days), approver=staff[0].name)
        tests.append(test)
        keys.append(_key(db, test, keys[-1] if keys else None))
    _paper(db, "Genetics chapter practice", now, draft=True)
    assigned_test = _paper(db, "Weekly reassessment", now - timedelta(days=1), approver=staff[0].name)
    assigned_key = _key(db, assigned_test)
    assignment = db.scalar(select(models.TestAssignment).where(models.TestAssignment.test_id == assigned_test.id,
                           models.TestAssignment.batch_id == batches[0].id))
    if assignment is None:
        assignment = models.TestAssignment(test_id=assigned_test.id, batch_id=batches[0].id,
                     due_date=(models.ist_today() + timedelta(days=7)).isoformat(), created_at=assigned_test.created_at,
                     delivery_mode="online", max_attempts=1, duration_min=30, result_visibility="after_release")
        if hasattr(models.TestAssignment, "is_demo"):
            assignment.is_demo = True
        db.add(assignment)
        db.flush()
    sheets = {}
    for index, batch in enumerate(batches):
        for student, name in enumerate(STUDENTS[index]):
            for sitting, (test, rubric) in enumerate(zip(tests, keys)):
                base = (5, 9, 14, 18, 22, 25, 28, 30)[student] + (index // 2 - 1) * 3
                gain = (0, 8, 12)[sitting] if student == 0 else (0, 2, 4)[sitting]
                sheets[index, student, sitting] = _sheet(db, batch, test, rubric, name,
                        min(30, max(1, base + gain)), test.created_at + timedelta(minutes=student))
            if index == 0 and student < 4:
                _sheet(db, batch, assigned_test, assigned_key, name, 12 + student * 4,
                       assigned_test.created_at + timedelta(hours=2, minutes=student), assignment)
    for index, status in enumerate(("closed", "assigned", "continue")):
        baseline = sheets[index * 2, 0, 0 if index == 0 else 2]
        action = f"Genetics practice and faculty check-in {index + 1}."
        existing = db.scalar(select(models.InterventionRecord).where(models.InterventionRecord.is_demo.is_(True),
                             models.InterventionRecord.submission_id == baseline.id,
                             models.InterventionRecord.action == action))
        if existing is None:
            applied = baseline.created_at + timedelta(days=1)
            record = outcomes.build_record(baseline, topic="Genetics", kind="study_focus", action=action,
                     applied_by=baseline.batch.faculty_lead, applied_at=applied, hours=3, compliance=0.9, now=applied)
            record.due_date = (applied + timedelta(days=7)).date().isoformat()
            record.status = status
            record.retest_test_id = tests[1].id if index == 0 else None
            record.decision_note = "Retest improved; continue weekly practice." if index == 0 else None
            db.add(record)
    db.flush()
    counts = {name: db.scalar(select(func.count()).select_from(model)) - before[name]
              for name, model in tables.items()}
    counts["students"] = db.scalar(select(func.count(func.distinct(models.StudentSubmission.student_ref)))
                                   .where(models.StudentSubmission.is_demo.is_(True))) - student_count
    counts["batches_attached"] = attached
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Print counts without changing the database.")
    args = parser.parse_args(argv)
    database_url = os.environ.get("DATABASE_URL") or f"sqlite:///{(BACKEND / '3ilens.db').as_posix()}"
    url = make_url(database_url)
    engine = None
    try:
        require_models()
        if args.dry_run:
            if url.get_backend_name() != "sqlite":
                raise RuntimeError("--dry-run requires the app's SQLite database.")
            engine = create_engine("sqlite://")
            if url.database and url.database != ":memory:" and Path(url.database).exists():
                source = sqlite3.connect(Path(url.database).resolve().as_uri() + "?mode=ro", uri=True)
                destination = engine.raw_connection()
                try:
                    source.backup(destination.driver_connection)
                finally:
                    source.close()
                    destination.close()
        else:
            engine = create_engine(database_url)
        models.Base.metadata.create_all(engine)
        models._ensure_columns(engine)
        with Session(engine) as db:
            counts = seed_demo_institute(db)
            if not args.dry_run:
                db.commit()
        print(json.dumps(counts, sort_keys=True))
        return 0
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
