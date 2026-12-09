"""Measured NEET weights retain chapter coverage and legacy effort assumptions."""
from __future__ import annotations

from collections import Counter

import pytest

import analytics
from database import Batch, EvaluationResult, Rubric

VERSION = "neet-pyq-2022-2026-5p"
SOURCE = (
    "Measured from NEET 2022-2026 main papers (5 papers) in the 3iLens question bank; "
    "chapter tags assigned by Claude and audited"
)


def test_measured_matrix_contains_all_80_syllabus_chapters_and_13_legacy_rollups():
    matrix = analytics.load_matrix("NEET")
    assert matrix is not None
    assert matrix["version"] == VERSION and matrix["source"] == SOURCE
    assert matrix["illustrative"] is False and matrix["confidence"] == 0.84
    assert matrix["total_marks"] == 720
    assert matrix["measured_fields"] == ["avg_questions_per_paper", "avg_marks", "weightage_rank"]
    assert matrix["window"] == {
        "label": "NEET 2022-2026 main papers (5)", "start_year": 2022, "end_year": 2026,
        "paper_count": 5, "normalised_questions_per_paper": 180,
        "papers": ["neet-2022-phase-1", "neet-2023", "neet-2024", "neet-2025", "neet-2026"],
    }
    canonical = [r for r in matrix["chapters"] if not r.get("rollup")]
    rollups = [r for r in matrix["chapters"] if r.get("rollup")]
    assert len(canonical) == 80 and len(rollups) == 13
    assert Counter(r["subject"] for r in canonical) == {"Biology": 32, "Chemistry": 20, "Physics": 28}
    syllabus = {(subject, chapter) for subject, chapters in matrix["syllabus"].items() for chapter in chapters}
    assert {(r["subject"], r["chapter"]) for r in canonical} == syllabus
    for subject, chapter in syllabus:
        mapped = analytics.map_chapter(chapter, subject, None)
        assert mapped is not None and not mapped.get("rollup")
        assert (mapped["subject"], mapped["chapter"]) == (subject, chapter)
    assert len({(r["subject"], r["chapter"]) for r in matrix["chapters"]}) == 93
    assert max(r["avg_marks"] for r in canonical) == 21.76
    assert analytics._lower_third_marks("NEET") == 6.44
    inherited = [r for r in canonical if r["effort_hours"]["from_mid"] > 0]
    new_chapters = [r for r in canonical if r["effort_hours"]["from_mid"] == 0]
    assert len(inherited) == 19 and len(new_chapters) == 61
    assert all(r["confidence"] == 0.3 for r in matrix["chapters"])
    assert all(r["historic_error_rate"] is None for r in new_chapters)
    # A large unit can have more marks than any individual syllabus chapter.
    genetics = next(r for r in rollups if r["chapter"] == "Genetics")
    assert genetics["avg_marks"] == 42.76 and genetics["confidence"] == 0.3
    assert genetics["effort_hours"] == {"from_low": 9.0, "from_mid": 6.0, "from_high": 3.0}


@pytest.mark.parametrize(
    ("topic", "subject", "rubric_chapter", "expected", "marks"),
    [
        ("Laws of Motion", "Physics", "Mechanics", "Laws of Motion", 6.16),
        ("Mechanics", "Physics", "Laws of Motion", "Laws of Motion", 6.16),
        ("Hydrocarbons", "Chemistry", "Organic Chemistry", "Hydrocarbons", 6.32),
        ("Organic Chemistry", "Chemistry", "Hydrocarbons", "Hydrocarbons", 6.32),
        ("Electric Charges and Fields", "Physics", "Electrostatics", "Electric Charges and Fields", 3.88),
        ("Electrostatics", "Physics", "Electric Charges and Fields", "Electric Charges and Fields", 3.88),
        ("Principles of Inheritance and Variation", "Biology", "Genetics",
         "Principles of Inheritance and Variation", 21.0),
        ("Genetics", "Biology", "Principles of Inheritance and Variation",
         "Principles of Inheritance and Variation", 21.0),
    ],
)
def test_canonical_topic_or_rubric_chapter_beats_coarse_units(topic, subject, rubric_chapter, expected, marks):
    row = analytics.map_chapter(topic, subject, rubric_chapter)
    assert row is not None and row["chapter"] == expected
    assert row["avg_marks"] == marks and not row.get("rollup")


def test_canonical_collisions_use_measured_weights_and_keep_legacy_effort():
    for topic, subject, marks, hours in (
        ("Thermodynamics", "Physics", 3.08, 6.0),
        ("Molecular Basis of Inheritance", "Biology", 21.76, 4.0),
    ):
        row = analytics.map_chapter(topic, subject, None)
        assert row is not None and not row.get("rollup")
        assert row["avg_marks"] == marks and row["confidence"] == 0.3
        assert row["effort_hours"]["from_mid"] == hours
    current = analytics.map_chapter("Current Electricity", "Physics", None)
    assert current is not None and current["avg_marks"] == 14.6
    assert current["effort_hours"]["from_mid"] == 7.0 and current["confidence"] == 0.3
    bonding = analytics.map_chapter("Chemical Bonding and Molecular Structure", "Chemistry", None)
    assert bonding is not None and bonding["avg_marks"] == 12.64
    assert bonding["effort_hours"]["from_mid"] == 5.0 and bonding["confidence"] == 0.3


def test_exact_legacy_subtopic_is_retained_until_a_canonical_rubric_chapter_is_given():
    slice_row = analytics.map_chapter("Mendelian Inheritance", "Biology", "Genetics")
    assert slice_row is not None and slice_row["chapter"] == "Mendelian Inheritance"
    assert slice_row["rollup"] is True and slice_row["avg_marks"] == 3.08
    assert slice_row["effort_hours"]["from_mid"] == 2.0
    chapter = analytics.map_chapter("Mendelian Inheritance", "Biology", "Principles of Inheritance and Variation")
    assert chapter is not None and chapter["chapter"] == "Principles of Inheritance and Variation"
    assert chapter["avg_marks"] == 21.0 and not chapter.get("rollup")


@pytest.mark.parametrize(
    ("alias", "expected", "marks", "hours"),
    [
        ("Mendelian Genetics", "Mendelian Inheritance", 3.08, 2.0),
        ("Principles of Inheritance", "Mendelian Inheritance", 3.08, 2.0),
        ("Monohybrid Cross", "Mendelian Inheritance", 3.08, 2.0),
        ("Dihybrid Cross", "Mendelian Inheritance", 3.08, 2.0),
        ("Test Cross", "Mendelian Inheritance", 3.08, 2.0),
        ("Incomplete Dominance", "Incomplete Dominance & Codominance", 2.24, 3.0),
        ("Codominance", "Incomplete Dominance & Codominance", 2.24, 3.0),
        ("Incomplete Dominance and Codominance", "Incomplete Dominance & Codominance", 2.24, 3.0),
        ("Multiple Alleles", "Incomplete Dominance & Codominance", 2.24, 3.0),
        ("Sex Linked Inheritance", "Sex-linked Inheritance", 4.12, 3.0),
        ("X-linked Inheritance", "Sex-linked Inheritance", 4.12, 3.0),
        ("Sex-linked Disorders", "Sex-linked Inheritance", 4.12, 3.0),
        ("Sex Determination", "Sex-linked Inheritance", 4.12, 3.0),
        ("Chromosomal Abnormalities", "Chromosomal Disorders", 1.72, 2.0),
        ("Aneuploidy", "Chromosomal Disorders", 1.72, 2.0),
    ],
)
def test_legacy_subtopic_aliases_keep_their_measured_slices_and_effort(alias, expected, marks, hours):
    row = analytics.map_chapter(alias, "Biology", None)
    assert row is not None and row["chapter"] == expected and row["rollup"] is True
    assert row["avg_marks"] == marks and row["effort_hours"]["from_mid"] == hours
    # An explicit syllabus chapter still wins over a finer alias supplied as the topic.
    canonical = analytics.map_chapter(alias, "Biology", "Principles of Inheritance and Variation")
    assert canonical is not None and canonical["chapter"] == "Principles of Inheritance and Variation"
    assert canonical["avg_marks"] == 21.0 and not canonical.get("rollup")


def test_every_syllabus_chapter_uses_its_measured_marks_instead_of_a_rubric_weight():
    matrix = analytics.load_matrix("NEET")
    assert matrix is not None
    canonical = [r for r in matrix["chapters"] if not r.get("rollup")]
    topics = [{"topic": r["chapter"], "chapter": r["chapter"], "subject": r["subject"],
               "score": 2.0, "max_marks": 4.0, "mastery": 50.0, "weightage": 0.99,
               "effort_hours": 3.5} for r in canonical]
    rows = analytics._plan_rows(topics, [], [], exam="NEET", days=45, ocr_mean=0.95)
    expected = {(r["subject"], r["chapter"]): r["avg_marks"] for r in canonical}
    assert len(rows) == 80
    for row in rows:
        assert row["_mapped"] is True
        assert row["exam_marks"] == expected[(row["subject"], row["chapter"])]
        assert row["_confidence"] == 0.3


def test_unknown_topic_gain_confidence_keeps_the_prior_default_below_frequency_confidence():
    matrix = analytics.load_matrix("NEET")
    assert matrix is not None and matrix["confidence"] == 0.84
    topics = [{"topic": "Quantum Gravity", "subject": "Physics", "chapter": None, "score": 4.0,
               "max_marks": 8.0, "mastery": 50.0, "weightage": 0.05, "effort_hours": 3.0, "n": 2}]
    [row] = analytics._plan_rows(topics, [], [], exam="NEET", days=45, ocr_mean=0.95)
    assert row["_mapped"] is False and row["_confidence"] == 0.3
    assert row["exam_marks"] == 36.0 and row["gain_marks"] == 12.6
    analytics._ranges(row)
    assert row["gain_low"] == 3.78 and row["gain_high"] == 18.0


def test_priority_rationales_replace_stale_matrix_labels_and_distinguish_subject_share():
    names = ("Molecular Basis of Inheritance", "Custom Biology Topic")
    topics = [{"topic": topic, "subject": "Biology", "chapter": None, "score": 2.0,
               "max_marks": 4.0, "mastery": 50.0, "weightage": 0.05, "effort_hours": 3.0}
              for topic in names]
    rows = analytics._plan_rows(topics, [], [], exam="NEET", days=45, ocr_mean=0.95)
    for rank, row in enumerate(rows, start=1):
        analytics._ranges(row)
        row["rank"] = rank
    result = EvaluationResult(
        total_score=4.0, total_marks=8.0, overall_mastery=50.0,
        roi_recommendations=[{"topic": topic, "trigger_questions": [], "intervention": {"source": "teacher"},
                              "rationale": "Recorded diagnosis. Illustrative matrix: stale marks and source."}
                             for topic in names],
    )
    measured, fallback = analytics._priority_items(
        result, [], topics, None,
        {"exam": "NEET", "days_to_exam": 45, "strategy_mode": "focused"}, rows,
    )
    assert measured["rationale"].startswith("Recorded diagnosis. Measured matrix: 21.76 of 720 exam marks;")
    assert f"Weightage {VERSION}; source: {SOURCE}." in measured["rationale"]
    assert fallback["rationale"].startswith("Recorded diagnosis. Subject mark share: 36 of 720 exam marks;")
    assert "Source: NEET subject weights x rubric marks share." in fallback["rationale"]
    assert VERSION not in fallback["rationale"] and SOURCE not in fallback["rationale"]
    assert all("Illustrative matrix" not in p["rationale"] and "stale" not in p["rationale"]
               for p in (measured, fallback))


@pytest.mark.parametrize(
    ("topic", "chapter"),
    [("Electric Charges and Fields", "Electrostatics"), ("Electrostatics", "Electric Charges and Fields")],
)
def test_electric_charges_plan_uses_its_own_measured_marks_and_inherited_effort(topic, chapter):
    result = EvaluationResult(
        total_score=2.0, total_marks=4.0, overall_mastery=50.0,
        topic_mastery=[{"topic": topic, "subject": "Physics", "chapter": chapter, "mastery": 50.0,
                        "score": 2.0, "max_marks": 4.0, "effort_hours": 3.5, "weightage": 0.05}],
        question_evaluations=[], roi_recommendations=[], confusions=[], strengths_gaps={"strengths": [], "gaps": []},
    )
    rubric = Rubric(name="Electrostatics", version="v1", total_marks=4.0,
                    content={"subject": "Physics", "questions": [
                        {"question": 1, "topic": topic, "chapter": chapter, "subject": "Physics",
                         "max_marks": 4.0, "effort_hours": 3.5},
                    ]})
    batch = Batch(name="NEET", exam="NEET", exam_type="NEET")
    plan = analytics.build_study_plan(result=result, rubric=rubric, batch=batch, days_to_exam=45)
    [row] = plan["topics"]
    assert row["chapter"] == "Electric Charges and Fields" and row["exam_marks"] == 3.88
    assert row["effort_hours"] == 7.0  # inherited Electrostatics band, not the 3.5-hour rubric fallback
    assert row["gain_marks"] == pytest.approx(3.88 * 0.35, abs=0.01)
    assert row["time_factor"] == pytest.approx(1 + 0.12 * 3.88 / 21.76, abs=0.001)
    assert row["roi"] == pytest.approx((3.88 * 0.35) * (1 + 0.12 * 3.88 / 21.76) / 7.0, abs=0.001)


def test_new_chapters_use_rubric_effort_without_fabricated_measurements():
    row = analytics.map_chapter("Units and Measurement", "Physics", None)
    assert row is not None and row["avg_marks"] == 11.56
    assert row["effort_hours"] == {"from_low": 0.0, "from_mid": 0.0, "from_high": 0.0}
    assert row["historic_error_rate"] is None and row["confidence"] == 0.3
    assert analytics.default_effort_hours("Units and Measurement", "Physics") is None
    result = EvaluationResult(
        total_score=2.0, total_marks=4.0, overall_mastery=50.0,
        topic_mastery=[{"topic": "Units and Measurement", "subject": "Physics", "chapter": "Units and Measurement",
                        "mastery": 50.0, "score": 2.0, "max_marks": 4.0, "effort_hours": 3.5}],
        question_evaluations=[], roi_recommendations=[], confusions=[], strengths_gaps={"strengths": [], "gaps": []},
    )
    rubric = Rubric(name="Units", version="v1", total_marks=4.0,
                    content={"subject": "Physics", "questions": [
                        {"question": 1, "topic": "Units and Measurement", "chapter": "Units and Measurement",
                         "subject": "Physics", "max_marks": 4.0, "effort_hours": 3.5},
                    ]})
    batch = Batch(name="NEET", exam="NEET", exam_type="NEET")
    plan = analytics.build_study_plan(result=result, rubric=rubric, batch=batch, days_to_exam=45)
    [topic] = plan["topics"]
    assert topic["exam_marks"] == 11.56 and topic["effort_hours"] == 3.5
    assert plan["calibrated"] is False
    assert plan["projected_score"]["label"] == "Illustrative - not a calibrated forecast"
