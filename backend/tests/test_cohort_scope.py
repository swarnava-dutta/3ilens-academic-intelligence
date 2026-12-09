"""Institute figures include only shared, complete attempts on comparable papers."""
from __future__ import annotations

from datetime import timedelta

import pytest

import cohort
import cohort_insights
import lms
import owner
import roster
import sittings
import whatif
from database import Batch, EvaluationResult, Rubric, StudentSubmission, SubmissionStatus, utcnow
from hashing import student_ref_for


def make_paper(db, *, questions: int = 180, name: str = "Full paper", total_marks: float | None = None,
               subject: str = "Biology", parent_id: int | None = None) -> Rubric:
    rubric = Rubric(name=name, version="v1", parent_id=parent_id, total_marks=total_marks or questions * 4,
                    content={"questions": [
                        {"question": n, "topic": "Genetics", "subject": subject, "max_marks": 4,
                         "question_type": "mcq", "correct_option": "A"}
                        for n in range(1, questions + 1)
                    ]})
    db.add(rubric)
    db.commit()
    return rubric


def make_sheet(db, rubric: Rubric, name: str, *, answered: int | None = None, right: int | None = None,
               origin: str = "staff", shared: bool = False, days_ago: int = 0) -> StudentSubmission:
    count = len(rubric.content["questions"])
    answered = count if answered is None else answered
    right = answered // 2 if right is None else right
    questions = [
        {**q, "estimated_marks": 4 if n < right else -1 if n < answered else 0,
         "outcome": "FULL" if n < right else "ZERO" if n < answered else "BLANK",
         "selected_option": "A" if n < right else "B" if n < answered else None,
         "student_answer": "A" if n < right else "B" if n < answered else "",
         "penalty": 1 if right <= n < answered else 0, "gaps": [], "strengths": []}
        for n, q in enumerate(rubric.content["questions"])
    ]
    score = sum(q["estimated_marks"] for q in questions)
    batch = db.query(Batch).order_by(Batch.id).first()
    date = utcnow() - timedelta(days=days_ago)
    sub = StudentSubmission(student_name=name, student_ref=student_ref_for(name), batch_id=batch.id,
                            rubric_id=rubric.id, original_filename="sheet.pdf", mime_type="application/pdf",
                            file_path="", status=SubmissionStatus.COMPLETED, created_at=date,
                            origin=origin, shared_with_institute=shared, is_demo=False)
    sub.result = EvaluationResult(total_score=score, total_marks=rubric.total_marks,
                                 overall_mastery=max(0, score / rubric.total_marks * 100),
                                 topic_mastery=[{"topic": "Genetics", "subject": rubric.content["questions"][0]["subject"],
                                                 "score": score, "max_marks": rubric.total_marks,
                                                 "mastery": max(0, score / rubric.total_marks * 100),
                                                 "weightage": 0.05, "effort_hours": 3,
                                                 "questions": list(range(1, count + 1))}],
                                 roi_recommendations=[], strengths_gaps={"strengths": [], "gaps": []},
                                 question_evaluations=questions, rubric_id=rubric.id, created_at=date,
                                 release_status="RELEASED")
    db.add(sub)
    db.commit()
    return sub


def test_private_practice_absent_from_every_institute_aggregate_then_shared(client, db_session):
    paper = make_paper(db_session)
    private = make_sheet(db_session, paper, "Private Student", origin="student")
    staff = make_sheet(db_session, paper, "Class Student")

    def verify(expected: int):
        body = cohort.build_cohort(db_session, per_student=True)
        assert body.completed == body.scope.students == expected
        assert len(roster.build_roster(db_session)["rows"]) == expected
        assert owner.dashboard(db_session)["totals"]["students_graded"] == expected
        rows, total = lms.result_rows(db_session, scope_institution_id=None)
        assert len(rows) == total == expected
        assert len(lms.students(db_session, None)) == expected
        assert len(whatif.scope(db_session)) == expected
        assert len(cohort.list_sittings(db_session)) == 1
        assert cohort.list_sittings(db_session)[0]["students"] == expected
        return body

    body = verify(1)
    assert [s.student_name for s in body.students_view] == [staff.student_name]
    assert private.student_name not in str(body.model_dump())
    assert private.id not in {s.id for s in sittings.history(db_session, [staff, private])}
    private.shared_with_institute = True
    db_session.commit()
    assert {s.student_name for s in verify(2).students_view} == {staff.student_name, private.student_name}


def test_partial_left_out_of_latest_averages_items_and_progress(client, db_session):
    paper = make_paper(db_session)
    complete = make_sheet(db_session, paper, "Same Student", days_ago=3)
    partial = make_sheet(db_session, paper, "Same Student", answered=6, right=6)
    only_partial = make_sheet(db_session, paper, "No Complete Student", answered=6)
    body = cohort.build_cohort(db_session, per_student=True, test_id=paper.id)
    assert body.completed == body.scope.students == 1
    assert body.headline.average_pct == pytest.approx(complete.result.total_score / 720 * 100)
    assert body.excluded.incomplete == ["No Complete Student", "Same Student"]
    assert sum(b.count for b in body.score_distribution) == 1
    assert body.scope.sheets == 1 and body.scope.superseded == []
    assert body.students_view[0].submission_id == complete.id
    rows = roster.build_roster(db_session)["rows"]
    assert next(r for r in rows if r["student_name"] == "Same Student")["latest"]["submission_id"] == complete.id
    assert next(r for r in rows if r["student_name"] == "No Complete Student")["latest"] is None
    assert owner.dashboard(db_session)["totals"]["average_pct"] == body.headline.average_pct
    assert {s.id for s in whatif.scope(db_session)} == {complete.id}
    assert lms.students(db_session, None)[0]["latest_submission_id"] is None
    assert sittings.pairs([partial, only_partial], [complete]) == []
    assert sittings.not_comparable_reason(complete, partial, sittings.Families(db_session)) == "an incomplete attempt"
    assert cohort_insights.item_analysis([complete] * 4 + [partial]) is None
    assert [r["students"] for r in cohort_insights.chapters([complete, partial])] == [1]


def test_different_short_papers_and_marks_do_not_compare(client, db_session):
    short_a = make_paper(db_session, questions=10, name="Short A")
    short_b = make_paper(db_session, questions=10, name="Short B")
    a = make_sheet(db_session, short_a, "Compare Student", days_ago=2)
    b = make_sheet(db_session, short_b, "Compare Student")
    families = sittings.Families(db_session)
    assert sittings.not_comparable_reason(a, b, families) == "a short test (under 45 questions)"
    assert sittings.progress([(a, b)], families)["mean_change"] is None
    full_a = make_paper(db_session, questions=45, name="Full A")
    full_b = make_paper(db_session, questions=45, name="Full B", total_marks=200)
    first = make_sheet(db_session, full_a, "Compare Student")
    second = make_sheet(db_session, full_b, "Compare Student")
    families = sittings.Families(db_session)
    assert sittings.not_comparable_reason(first, second, families) == "different total marks"
    second.result.total_marks = first.result.total_marks
    assert sittings.comparable(first, second, families)
    assert sittings.comparable(a, a, families)


@pytest.mark.parametrize(("students", "questions", "confidence", "suppressed"), [
    (2, 4, "limited", True), (3, 1, "limited", False), (3, 2, "moderate", False), (10, 4, "high", False),
])
def test_chapter_evidence(client, db_session, students, questions, confidence, suppressed):
    paper = make_paper(db_session, questions=questions)
    subs = [make_sheet(db_session, paper, f"Student {n}", right=0) for n in range(students)]
    [chapter] = cohort_insights.chapters(subs)
    assert chapter["confidence"] == confidence and chapter["suppressed"] is suppressed
    if suppressed:
        assert chapter["reteach_rank"] is None


def test_items_list_students_for_each_wrong_option_and_blank(client, db_session):
    paper = make_paper(db_session, questions=10)
    subs = [make_sheet(db_session, paper, name, right=0) for name in ["Zara", "Ada", "Mira", "Bo", "Cy"]]
    blank = make_sheet(db_session, paper, "Blank Last", answered=9, right=0)
    private = make_sheet(db_session, paper, "Private", origin="student", right=0)
    partial = make_sheet(db_session, paper, "Partial", answered=1, right=0)
    items = cohort_insights.item_analysis([*subs, blank, private, partial])
    assert items is not None
    item = items[-1]
    assert item["n"] == 6
    assert [s["student_name"] for s in item["students_wrong"]] == ["Ada", "Bo", "Cy", "Mira", "Zara"]
    assert {s["selected_option"] for s in item["students_wrong"]} == {"B"}
    assert item["students_blank"] == [{"submission_id": blank.id, "student_name": "Blank Last",
                                      "student_ref": blank.student_ref, "selected_option": None}]


def test_chapter_change_needs_enough_previous_observations(client, db_session):
    paper = make_paper(db_session, questions=4)
    before = [make_sheet(db_session, paper, f"Student {n}", days_ago=3) for n in range(2)]
    after = [make_sheet(db_session, paper, f"Student {n}") for n in range(3)]
    [chapter] = cohort_insights.chapters(after, before)
    assert not chapter["suppressed"]
    assert chapter["prev_mean"] is None and chapter["change"] is None
