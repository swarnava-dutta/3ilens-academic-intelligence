"""Student analytics: urgency, days-to-exam strategy, result extras, the Preparation ROI
engine v2 (study plan) and cohort extras.

Everything here is deterministic and must also work for OLD stored rows that lack the newer
report keys (defaults are filled in when the report is read).

* Urgency (classify_urgency, the one rule everywhere): >= 70% on_track, 55-70% needs_attention,
  < 55% at_risk; one level worse (capped) when 2+ topics have mastery < 40%.
* BRD ROI (insights.py) stays on roi_recommendations unchanged: weightage x (100 - mastery) /
  effort_hours, top 5, mastered >= 90% excluded. Engine v2 only feeds StudyPlan and the
  optional Priority fields (projected gain, target, range, qualitative rank).
* Engine v2 (build_study_plan), per topic, with measured chapter frequency
  (data/weightage/neet.json) and uncalibrated effort-response estimates:
      gain_marks  = exam_marks x max(0, 85 - mastery) / 100
      roi         = gain_marks x time_factor / effort_hours
      target_mastery = max(mastery, 85): the level gain_marks and effort_hours (base hours) refer
      to; allocated_hours is this window's share of effort_hours, and the projected score credits
      min(1, allocated / effort) of each focus topic's gap.
      time_factor = 1.0 (>= 90 days) | 1 + 0.12 x exam_marks/max_chapter_marks (30-89) |
                    0.76 + 0.5 x error (7-29) | 0.5 + 0.62 x mastery/100 + 0.25 x error (< 7)
  plus mode rules (broad / focused / revision / consolidation) that change which topics are
  in the top 5 and what the student does with them. Projections are labelled illustrative.
  Gains and projections use the UNROUNDED mastery (score / max); gain_high is capped at what is
  left to win; while a weak topic waits, a secure topic gets one refresher block a week.
* Student report blocks (key_insights, score_band, focus_topics, student_summary, the extended
  subject_rollup / outcome_counts): one number, one formula, one format - 1-decimal percentages
  from unrounded ratios, marks whole when whole, the real minus sign, and the MCQ vocabulary
  right / wrong / blank / bonus (marking.result_kind). The gain to the 85% target is
  max(0, 0.85 x max - score) on this paper's marks everywhere (I3, focus rows, subject roll-up).
"""
from __future__ import annotations

import json
import logging
import math
import re
from collections import Counter
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from statistics import fmean, median
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

import insights
import marking
import attempt_scope
import visibility
from config import get_settings
from database import Batch, EvaluationResult, Institution, Rubric, StudentSubmission, SubmissionStatus, ist_today
from hashing import student_key
from schemas import URGENCIES as URGENCY_LEVELS

logger = logging.getLogger("3ilens.analytics")

URGENCY_ON_TRACK = 70.0
URGENCY_AT_RISK = 55.0
LOW_TOPIC = 40.0
URGENCY_LABELS = {"on_track": "on track", "needs_attention": "needs attention", "at_risk": "at risk"}
URGENCY_RULE = (
    ">=70% on track, 55-70% needs attention, <55% at risk; one level worse when 2+ topics are below 40%"
)

MARKING_RULE = "Partial credit in 0.5-mark steps, clamped to each question max; totals summed server-side"
CALCULATION_VERSION = "roi-engine-v2-measured-weightage"
PROVISIONAL_NOTE = "All prescriptions are provisional pending teacher review."
PROJECTION_LABEL = "Illustrative - not a calibrated forecast"
FORECAST_REASON = "no calibrated effort-response data; chapter frequency does not calibrate study gains"

# --- engine v2 parameters (illustrative, see module docstring) ------------------------------
TARGET_MASTERY = 85.0
WEAK_MASTERY = 70.0             # quadrant split: weak < 70 <= strong
FOUNDATIONAL_MASTERY = 40.0     # "heavy" topic: learn from scratch
CONSOLIDATION_MIN_MASTERY = 50.0
OVER_INVEST_MASTERY = 80.0
HIGH_ROI_SHARE = 0.5            # high ROI = >= half the student's best ROI (relative, not absolute)
LOW_RETURN_SHARE = 0.25
REVISION_BOOST = 1.25           # topics with confusions or repeated gaps, revision mode
FOCUS_SIZE = 5
RESCUE_SIZE = 3                 # topics kept when a mode rule would exclude every topic
TOPIC_GAP_MASTERY = 60.0        # cohort: a student "needs" a topic below this
EXAM_TOTAL_MARKS = 720.0
CHECKPOINT_MINUTES = 45
MAX_DAY_MINUTES = 240
LIGHT_QUADRANTS = ("no_action", "maintain")  # secure topics: one refresher block while a weak topic waits
PLACEHOLDER_EFFORT_HOURS = 1.0  # the key-only rubric default: not a real effort estimate
NEET_SUBJECT_WEIGHTS = {"physics": 0.25, "chemistry": 0.25, "biology": 0.50, "botany": 0.25, "zoology": 0.25}

MATRIX_DIR = Path(__file__).resolve().parent / "data" / "weightage"
MATRIX_FILES = {"NEET": "neet.json"}
EXAM_OPTIONS: tuple[tuple[str, bool, str], ...] = (
    ("NEET", True, "Measured NEET chapter weights; effort-response estimates are not calibrated"),
    ("JEE Main", False, "Matrix not loaded in this PoC"),
    ("JEE Advanced", False, "Matrix not loaded in this PoC"),
    ("CAT", False, "Matrix not loaded in this PoC"),
    ("UPSC", False, "Matrix not loaded in this PoC"),
)

STRATEGY_TEXT = {
    "broad": ("Broad coverage", "Plenty of time: close foundational gaps across every assessed subject."),
    "focused": ("Focused improvement", "Concentrate study hours on the highest-return topics."),
    "revision": ("Revision sprint", "No large new topics this close to the exam: fix repeated errors."),
    "consolidation": ("Consolidation", "Final days: maintain secure topics and avoid new material."),
}
MODE_RULE = {
    "broad": "topics ranked by recoverable exam marks; foundational (<40%) topics allowed; one slot reserved "
             "per assessed subject with a gap",
    "focused": "topics ranked by ROI (marks recoverable per study hour, time factor 1 + 0.12 x exam marks/maximum chapter marks)",
    "revision": "topics ranked by ROI with an error-rate time factor; no large new topics (effort above a third of "
                "the weekly budget, or mastery below 40%); topics with confusions or repeated gaps boosted 25%",
    "consolidation": "only topics at 50%+ mastery; maintain and secure marks, no new material",
}
TIME_FACTOR_RULE = {
    "broad": "1 (90+ days)",
    "focused": "1 + 0.12 × exam marks ÷ maximum chapter marks (30-89 days)",
    "revision": "0.76 + 0.5 × error rate (7-29 days)",
    "consolidation": "0.5 + 0.62 × mastery/100 + 0.25 × error rate (under 7 days)",
    None: "1 (exam date unknown - focused rule)",
}
ACTIVITY_NOTES = {
    "learn": "Concept lesson with worked examples, then 3 guided questions",
    "drill": "Timed practice on the missed question types",
    "fix_errors": "Re-attempt the missed questions, then 5 fresh items",
    "review": "Maintenance recall: 5 mixed questions",
}
ACTION_ACTIVITY = {"learn": "learn", "drill": "drill", "fix_errors": "fix_errors", "maintain": "review", "none": "review"}
_STOP = {"and", "the", "of", "in", "a", "an"}


# --------------------------------------------------------------------------- #
# Urgency and exam-date rules
# --------------------------------------------------------------------------- #
def percentage(result: EvaluationResult | Any) -> float:
    """Score as a 0-100 percentage of the rubric total (1 decimal). round(), as the stored
    overall_mastery (insights._percent) rounds the same ratio; sittings.r1 rounds the dashboard means."""
    try:
        total = float(result.total_marks or 0)
        score = float(result.total_score or 0)
    except (TypeError, ValueError):
        return 0.0
    if total <= 0:
        return 0.0
    return round(max(0.0, min(100.0, score / total * 100.0)), 1)


def _fmt(value: float) -> str:
    return f"{value:g}" if float(value) == int(value) else f"{value:.1f}"


def classify_urgency(pct: float, topic_mastery: list[dict[str, Any]] | None) -> tuple[str, list[str]]:
    """>=70 on_track, 55-70 needs_attention, <55 at_risk; one level worse (capped at at_risk)
    when 2 or more topics have mastery < 40. Returns (urgency, reasons)."""
    pct = float(pct)
    if pct >= URGENCY_ON_TRACK:
        level = 0
        reasons = [f"Score {_fmt(pct)}% is in the on-track band (>= {_fmt(URGENCY_ON_TRACK)}%)."]
    elif pct >= URGENCY_AT_RISK:
        level = 1
        reasons = [
            f"Score {_fmt(pct)}% is in the needs-attention band "
            f"({_fmt(URGENCY_AT_RISK)}-{_fmt(URGENCY_ON_TRACK)}%)."
        ]
    else:
        level = 2
        reasons = [f"Score {_fmt(pct)}% is in the at-risk band (< {_fmt(URGENCY_AT_RISK)}%)."]

    low: list[tuple[str, float]] = []
    for topic in topic_mastery or []:
        if not isinstance(topic, dict):
            continue
        try:
            mastery = float(topic.get("mastery"))
        except (TypeError, ValueError):
            continue
        if mastery < LOW_TOPIC:
            low.append((str(topic.get("topic") or "Unnamed topic"), mastery))
    if low:
        listed = ", ".join(f"{name} ({_fmt(m)}%)" for name, m in low)
        if len(low) >= 2:
            if level < 2:
                level += 1
                reasons.append(f"{len(low)} topics below {_fmt(LOW_TOPIC)}%: {listed} - moved one level worse.")
            else:
                reasons.append(f"{len(low)} topics below {_fmt(LOW_TOPIC)}%: {listed}.")
        else:
            reasons.append(f"1 topic below {_fmt(LOW_TOPIC)}%: {listed}.")
    return URGENCY_LEVELS[level], reasons


def result_urgency(result: EvaluationResult) -> tuple[str, list[str], float]:
    pct = percentage(result)
    urgency, reasons = classify_urgency(pct, result.topic_mastery or [])
    return urgency, reasons, pct


def exam_date_for(batch: Batch | None) -> tuple[str | None, bool]:
    """(ISO exam date, assumed). NULL on the batch means the configured NEET_EXAM_DATE default."""
    stored = (getattr(batch, "exam_date", None) or "").strip() if batch is not None else ""
    if stored:
        return stored, False
    return get_settings().default_exam_date, True


def days_to_exam(batch: Batch | None, today: date | None = None) -> int | None:
    """Whole days from today (IST) to the batch's exam date; None if unknown or already past."""
    exam_date, _ = exam_date_for(batch)
    if not exam_date:
        return None
    try:
        exam = date.fromisoformat(exam_date)
    except ValueError:
        return None
    days = (exam - (today or ist_today())).days
    return days if days >= 0 else None


_days_to_exam = days_to_exam  # build_study_plan's keyword argument shadows the function name


def strategy_mode_for(days: int | None) -> str | None:
    """>= 90 broad, 30-89 focused, 7-29 revision, 0-6 consolidation; None when unknown."""
    if days is None:
        return None
    if days >= 90:
        return "broad"
    if days >= 30:
        return "focused"
    if days >= 7:
        return "revision"
    return "consolidation"


def _days_text(days: int | None) -> str:
    if days is None:
        return "exam date unknown"
    return f"{marking.plural(days, 'day')} to exam"


# --------------------------------------------------------------------------- #
# Weightage matrix
# --------------------------------------------------------------------------- #
def exam_options() -> list[dict[str, Any]]:
    options = []
    for exam, enabled, note in EXAM_OPTIONS:
        matrix = load_matrix(exam) if enabled else None
        if matrix:
            note = f"{matrix['version']}: {matrix['source']}"
        options.append({"exam": exam, "enabled": enabled, "note": note})
    return options


def _exam_key(exam: str | None) -> str:
    return (exam or "").strip().upper()


@lru_cache(maxsize=8)
def _load_matrix_file(name: str) -> dict[str, Any]:
    return json.loads((MATRIX_DIR / name).read_text(encoding="utf-8"))


def load_matrix(exam: str | None = "NEET") -> dict[str, Any] | None:
    """The chapter weightage matrix for an exam (read-only - do not mutate), or None."""
    name = MATRIX_FILES.get(_exam_key(exam))
    if name is None:
        return None
    try:
        return _load_matrix_file(name)
    except (OSError, ValueError):
        return None


def _key(text: Any) -> str:
    words = re.findall(r"[a-z0-9]+", str(text or "").casefold())
    return " ".join(w for w in words if w not in _STOP)


@lru_cache(maxsize=8)
def _matrix_index(name: str) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], float]:
    matrix = _load_matrix_file(name)
    by_name: dict[str, dict[str, Any]] = {}
    by_alias: dict[str, dict[str, Any]] = {}
    for row in matrix.get("chapters") or []:
        by_name.setdefault(_key(row.get("chapter")), row)
    # Exact syllabus names still win; legacy aliases retain their topic-level effort bands.
    for row in sorted(matrix.get("chapters") or [], key=lambda row: not row.get("rollup", False)):
        for alias in row.get("aliases") or []:
            by_alias.setdefault(_key(alias), row)
    # Legacy units and topic slices use a different scale from syllabus chapters.
    marks = sorted(float(row.get("avg_marks") or 0) for row in _matrix_chapters(matrix))
    lower_third = marks[max(0, math.ceil(len(marks) / 3) - 1)] if marks else 0.0
    return by_name, by_alias, lower_third


def _matrix_chapters(matrix: dict[str, Any]) -> list[dict[str, Any]]:
    syllabus = matrix.get("syllabus") or {}
    canonical = {(subject, chapter) for subject, chapters in syllabus.items() for chapter in chapters}
    return [row for row in matrix.get("chapters") or []
            if (row.get("subject"), row.get("chapter")) in canonical] if canonical else [
        row for row in matrix.get("chapters") or [] if not row.get("parent") and not row.get("rollup")]


def _max_chapter_marks(exam: str | None = "NEET") -> float:
    return max((num(row.get("avg_marks")) for row in _matrix_chapters(load_matrix(exam) or {})), default=0.0)


def _matrix_label(exam: str | None = "NEET") -> str:
    matrix = load_matrix(exam) or {}
    return "Illustrative matrix" if matrix.get("illustrative", True) else "Measured matrix"


def _subject_ok(row_subject: Any, subject: Any) -> bool:
    row, own = str(row_subject or "").casefold(), str(subject or "").casefold()
    known = {"physics", "chemistry", "biology", "botany", "zoology"}
    if own not in known or row == own:
        return True
    return row == "biology" and own in ("botany", "zoology")


def map_chapter(topic: str, subject: str | None, rubric_chapter: str | None, exam: str | None = "NEET") -> dict[str, Any] | None:
    """Prefer syllabus chapter names, then retain exact topic and alias mappings."""
    name = MATRIX_FILES.get(_exam_key(exam))
    if name is None or load_matrix(exam) is None:
        return None
    by_name, by_alias, _ = _matrix_index(name)
    for candidate in (topic, rubric_chapter):
        key = _key(candidate)
        row = by_name.get(key) if key else None
        if row is not None and not row.get("rollup") and _subject_ok(row.get("subject"), subject):
            return row
    for candidate in (topic, rubric_chapter):
        key = _key(candidate)
        if not key:
            continue
        for index in (by_name, by_alias):
            row = index.get(key)
            if row is not None and _subject_ok(row.get("subject"), subject):
                return row
    return None


def default_effort_hours(topic: str, subject: str | None = None, chapter: str | None = None) -> float | None:
    """Matrix from_mid effort for a topic (rubric drafting default), or None when unmapped."""
    row = map_chapter(topic, subject, chapter)
    if row is None:
        return None
    return float((row.get("effort_hours") or {}).get("from_mid") or 0) or None


def _lower_third_marks(exam: str | None) -> float:
    name = MATRIX_FILES.get(_exam_key(exam))
    if name is None or load_matrix(exam) is None:
        return 0.0
    return _matrix_index(name)[2]


# --------------------------------------------------------------------------- #
# Defaults for stored lists (old rows lack the newer keys)
# --------------------------------------------------------------------------- #
def _rubric_questions(rubric: Rubric | None) -> list[dict[str, Any]]:
    content = (rubric.content if rubric is not None else None) or {}
    return [q for q in content.get("questions") or [] if isinstance(q, dict)]


def _criteria_by_question(rubric: Rubric | None) -> dict[int, list[str]]:
    out: dict[int, list[str]] = {}
    for q in _rubric_questions(rubric):
        try:
            out[int(q.get("question"))] = [str(c) for c in q.get("grading_criteria") or [] if str(c).strip()]
        except (TypeError, ValueError):
            continue
    return out


def _question_items(result: EvaluationResult) -> list[dict[str, Any]]:
    items = []
    for raw in result.question_evaluations or []:
        if not isinstance(raw, dict):
            continue
        item = dict(raw)
        item["outcome"] = insights.outcome_of(item)
        item.setdefault("source_pages", [])
        item.setdefault("uncertain_words", [])
        item.setdefault("corrected_by_faculty", False)
        items.append(item)
    return items


def _topic_items(result: EvaluationResult, questions: list[dict[str, Any]], rubric: Rubric | None) -> list[dict[str, Any]]:
    chapters: dict[str, str] = {}
    for q in _rubric_questions(rubric):
        if q.get("chapter") and q.get("topic"):
            chapters.setdefault(str(q["topic"]), str(q["chapter"]))
    by_topic: dict[str, list[dict[str, Any]]] = {}
    for q in questions:
        by_topic.setdefault(str(q.get("topic")), []).append(q)
    ranks = {
        str(p.get("topic")): index
        for index, p in enumerate(result.roi_recommendations or [], start=1)
        if isinstance(p, dict)
    }
    items = []
    for raw in result.topic_mastery or []:
        if not isinstance(raw, dict):
            continue
        item = dict(raw)
        topic_questions = by_topic.get(str(item.get("topic")), [])
        outcomes = Counter(q["outcome"] for q in topic_questions)
        if not item.get("chapter"):
            item["chapter"] = chapters.get(str(item.get("topic")))
        item.setdefault("questions", [q.get("question") for q in topic_questions])
        item.setdefault("n", len(topic_questions))
        item.setdefault("full", outcomes["FULL"])
        item.setdefault("partial", outcomes["PARTIAL"])
        item.setdefault("zero", outcomes["ZERO"])
        item.setdefault("blank", outcomes["BLANK"])
        item["priority_rank"] = ranks.get(str(item.get("topic")))
        items.append(item)
    return items


def _nudge_items(result: EvaluationResult) -> list[dict[str, Any]]:
    items = []
    for raw in result.teaching_nudges or []:
        if not isinstance(raw, dict) or not raw.get("label") or not raw.get("text"):
            continue
        item = dict(raw)
        if item.get("priority") not in ("high", "medium", "low"):
            item["priority"] = "medium"
        item.setdefault("topic", None)
        item.setdefault("question_refs", [])
        if item.get("source") not in ("ai", "template", "faculty"):
            item["source"] = "ai"
        items.append(item)
    return items


def _confusion_items(result: EvaluationResult) -> list[dict[str, Any]]:
    items = []
    for raw in result.confusions or []:
        if isinstance(raw, dict) and raw.get("concept_a") and raw.get("concept_b"):
            item = dict(raw)
            item.setdefault("question", None)
            item.setdefault("evidence", "")
            items.append(item)
    return items[: insights.MAX_CONFUSIONS]


def _kind(q: dict[str, Any]) -> str:
    kind = q.get("result_kind")
    return kind if kind in marking.RESULT_KINDS else marking.result_kind(q)


def outcome_counts(questions: list[dict[str, Any]]) -> dict[str, int]:
    counts = Counter(insights.outcome_of(q) for q in questions)
    kinds = Counter(_kind(q) for q in questions)
    return {
        "full": counts["FULL"],
        "partial": counts["PARTIAL"],
        "zero": counts["ZERO"],
        "blank": counts["BLANK"],
        "mapped": sum(1 for q in questions if str(q.get("student_answer") or "").strip()),
        "total_questions": len(questions),
        "right": kinds["right"],
        "wrong": kinds["wrong"],
        "bonus": kinds["bonus"],
        "attempted": kinds["right"] + kinds["wrong"] + kinds["partial"] + kinds["zero"],
    }


def _group_stats(items: list[dict[str, Any]]) -> dict[str, Any]:
    """result_kind counts and marks of a group of questions (a subject, a chapter, the paper)."""
    kinds = Counter(_kind(q) for q in items)
    right, wrong, blank, bonus = kinds["right"], kinds["wrong"], kinds["blank"], kinds["bonus"]
    attempted = right + wrong + kinds["partial"] + kinds["zero"]
    scorable = len(items) - bonus
    score = sum(num(q.get("estimated_marks")) for q in items)
    max_marks = sum(num(q.get("max_marks")) for q in items)
    ordered = sorted(items, key=lambda q: num(q.get("question")))
    return {
        "n": len(items),
        "right": right,
        "wrong": wrong,
        "blank": blank,
        "bonus": bonus,
        "partial": kinds["partial"],
        "zero": kinds["zero"],
        "attempted": attempted,
        "scorable": scorable,
        "score": score,
        "max_marks": max_marks,
        "pct_exact": max(0.0, min(100.0, score / max_marks * 100.0)) if max_marks > 0 else 0.0,
        "penalty": sum(num(q.get("penalty")) for q in items if _kind(q) != "bonus"),
        "bonus_marks": sum(num(q.get("estimated_marks")) for q in items if _kind(q) == "bonus"),
        "blank_marks": sum(num(q.get("max_marks")) for q in items if _kind(q) == "blank"),
        # answered questions that lost marks first (wrong / partial / zero), then the blanks
        "wrong_refs": [int(q["question"]) for q in ordered
                       if _kind(q) in ("wrong", "partial", "zero") and isinstance(q.get("question"), int)],
        "blank_refs": [int(q["question"]) for q in ordered
                       if _kind(q) == "blank" and isinstance(q.get("question"), int)],
    }


def _band_of(pct: float) -> str:
    return "on_track" if pct >= URGENCY_ON_TRACK else ("needs_attention" if pct >= URGENCY_AT_RISK else "at_risk")


def _diagnosis(stats: dict[str, Any]) -> str:
    """'solid' at >= 70%; else 'skipping' when blanks >= 2 x lost answers, 'wrong_answers' when lost
    answers >= 2 x blanks, otherwise 'mixed'."""
    if stats["pct_exact"] >= URGENCY_ON_TRACK:
        return "solid"
    lost = stats["wrong"] + stats["partial"] + stats["zero"]
    blank = stats["blank"]
    if blank and blank >= 2 * lost:
        return "skipping"
    if lost and lost >= 2 * blank:
        return "wrong_answers"
    return "mixed"


def _diagnosis_action(stats: dict[str, Any]) -> str:
    """The one study action of a diagnosis (focus list, plan table, calendar and nudges agree):
    solid -> review; skipping, or below 40% whatever the cause -> learn (rebuild the basics); wrong
    answers -> drill (fix the errors); mixed -> learn when blanks are at least the lost answers, else
    drill."""
    diagnosis = _diagnosis(stats)
    if diagnosis == "solid":
        return "review"
    if diagnosis == "skipping" or stats["pct_exact"] < FOUNDATIONAL_MASTERY:
        return "learn"
    if diagnosis == "wrong_answers":
        return "drill"
    lost = stats["wrong"] + stats["partial"] + stats["zero"]
    return "learn" if stats["blank"] >= lost else "drill"


def _slug(text: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").casefold()).strip("-") or "x"


def _subject_groups(
    topics: list[dict[str, Any]], questions: list[dict[str, Any]], rubric: Rubric | None = None
) -> dict[str, list[dict[str, Any]]]:
    """Questions by subject (topic_mastery's subject for the topic, else the rubric question's)."""
    subject_of = {str(t.get("topic")): str(t.get("subject") or "General") for t in topics}
    rubric_subject: dict[int, str] = {}
    for rq in _rubric_questions(rubric):
        try:
            rubric_subject[int(rq.get("question"))] = str(rq.get("subject") or "").strip()
        except (TypeError, ValueError):
            continue
    groups: dict[str, list[dict[str, Any]]] = {}
    for q in questions:
        subject = subject_of.get(str(q.get("topic"))) or rubric_subject.get(q.get("question")) or "General"
        groups.setdefault(subject, []).append(q)
    return groups


def _subject_rollup(
    topics: list[dict[str, Any]], questions: list[dict[str, Any]], rubric: Rubric | None = None
) -> list[dict[str, Any]]:
    rollup = []
    for subject, items in _subject_groups(topics, questions, rubric).items():
        counts = outcome_counts(items)
        stats = _group_stats(items)
        score = round(stats["score"], 2)
        max_marks = round(stats["max_marks"], 2)
        diagnosis = _diagnosis(stats)
        rollup.append(
            {
                "subject": subject,
                "questions": len(items),
                "full": counts["full"],
                "partial": counts["partial"],
                "zero": counts["zero"],
                "blank": counts["blank"],
                "score": score,
                "max_marks": max_marks,
                "pct": round(stats["pct_exact"], 1),
                "right": stats["right"],
                "wrong": stats["wrong"],
                "blank_scorable": stats["blank"],
                "bonus": stats["bonus"],
                "bonus_marks": round(stats["bonus_marks"], 2),
                "attempted": stats["attempted"],
                "attempt_rate": round(stats["attempted"] / stats["scorable"], 4) if stats["scorable"] else None,
                "accuracy_attempted": round(stats["right"] / stats["attempted"], 4) if stats["attempted"] else None,
                "penalty": round(stats["penalty"], 2),
                "marks_dropped": round(max_marks - score, 2),
                "gain_to_target": round(_gain(stats), 2),
                "band": _band_of(stats["pct_exact"]),
                "diagnosis": diagnosis,
            }
        )
    return rollup


def _gain(stats: dict[str, Any], target: float = TARGET_MASTERY) -> float:
    """Marks to reach the target on THIS paper: max(0, target% x max - score), unrounded."""
    return max(0.0, target / 100.0 * stats["max_marks"] - stats["score"])


def _ocr_mean(questions: list[dict[str, Any]]) -> float | None:
    values = []
    for q in questions:
        if str(q.get("student_answer") or "").strip():
            try:
                values.append(float(q.get("confidence") or 0))
            except (TypeError, ValueError):
                continue
    return round(fmean(values), 3) if values else None


def num(value: Any, default: float = 0.0) -> float:
    """A float from a stored / JSON value; the default for None, text, NaN or infinity."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _g(value: float, digits: int = 2) -> str:
    """Compact number: 24.0 -> '24', 1.111 -> '1.11'."""
    rounded = round(float(value), digits)
    return f"{rounded:g}" if rounded == int(rounded) else f"{rounded:.{digits}f}".rstrip("0").rstrip(".")


def _short_topic(topic: str) -> str:
    words = [w for w in str(topic).split() if w not in ("&", "and", "-")]
    return " ".join(words[:2]) or str(topic)


def _exact_mastery(topic: dict[str, Any]) -> float:
    """0-100 mastery from the UNROUNDED score / max_marks when the stored (1-decimal) mastery is its
    rounding; the stored value otherwise (hand-built rows). Projections never compound a rounding."""
    stored = max(0.0, min(100.0, num(topic.get("mastery"))))
    max_marks, score = num(topic.get("max_marks")), num(topic.get("score"))
    if max_marks <= 0:
        return stored
    exact = max(0.0, min(100.0, score / max_marks * 100.0))
    return exact if abs(exact - stored) <= 0.05 + 1e-9 else stored


def _exact_pct(result: EvaluationResult | Any) -> float:
    """Unrounded 0-100 score percentage (percentage() is its 1-decimal display form)."""
    try:
        total, score = float(result.total_marks or 0), float(result.total_score or 0)
    except (TypeError, ValueError):
        return 0.0
    return max(0.0, min(100.0, score / total * 100.0)) if total > 0 else 0.0


# --------------------------------------------------------------------------- #
# Engine v2: study plan
# --------------------------------------------------------------------------- #
def _time_factor(days: int | None, exam_marks: float, mastery: float, err: float, exam: str | None = "NEET") -> float:
    if days is None or days >= 90:
        return 1.0
    if days >= 30:
        maximum = _max_chapter_marks(exam)
        return 1.0 + 0.12 * (exam_marks / maximum) if maximum > 0 else 1.0
    if days >= 7:
        return 0.76 + 0.5 * err
    return 0.5 + 0.62 * (mastery / 100.0) + 0.25 * err


def _effort_band(mastery: float, bands: dict[str, Any]) -> float:
    if mastery < FOUNDATIONAL_MASTERY:
        value = bands.get("from_low")
    elif mastery < WEAK_MASTERY:
        value = bands.get("from_mid")
    else:
        value = bands.get("from_high")
    return num(value)


def _plan_rows(
    topics: list[dict[str, Any]],
    questions: list[dict[str, Any]],
    confusions: list[dict[str, Any]],
    *,
    exam: str,
    days: int | None,
    ocr_mean: float | None,
) -> list[dict[str, Any]]:
    """One engine row per topic (with private helper keys prefixed by '_')."""
    matrix = load_matrix(exam) or {}
    # Frequency stability does not establish confidence in an effort-response estimate.
    matrix_conf = 0.3 if matrix.get("measured_fields") else num(matrix.get("confidence"), 0.3)
    topic_of_question = {q.get("question"): str(q.get("topic")) for q in questions}
    confused_topics = {topic_of_question.get(c.get("question")) for c in confusions if c.get("question") is not None}
    subject_totals: dict[str, float] = {}
    for t in topics:
        subject_totals[str(t.get("subject") or "General")] = subject_totals.get(str(t.get("subject") or "General"), 0.0) + num(t.get("max_marks"))
    rows = []
    for t in topics:
        name = str(t.get("topic") or "")
        subject = str(t.get("subject") or "General")
        max_marks, score = num(t.get("max_marks")), num(t.get("score"))
        mastery = _exact_mastery(t)  # unrounded score / max when the stored mastery is its rounding
        row = map_chapter(name, subject, t.get("chapter"), exam)
        if row is not None:
            exam_marks = num(row.get("avg_marks"))
            effort = _effort_band(mastery, row.get("effort_hours") or {})
            hist_err = row.get("historic_error_rate")
            confidence = num(row.get("confidence"), matrix_conf)
            chapter = str(row.get("chapter"))
        else:
            weightage = t.get("weightage")
            if weightage is None:
                share = max_marks / subject_totals[subject] if subject_totals.get(subject) else 0.0
                weightage = NEET_SUBJECT_WEIGHTS.get(subject.casefold(), 1.0 / max(1, len(subject_totals))) * share
            exam_marks = num(weightage) * EXAM_TOTAL_MARKS
            effort, hist_err, confidence = 0.0, None, matrix_conf
            chapter = t.get("chapter") or None
        subject_level = norm(name) == norm(subject)
        effort_source = "matrix" if effort > 0 else "rubric"
        if effort <= 0:
            effort = num(t.get("effort_hours"), 1.0) or 1.0
            # A whole subject, or the 1 h rubric default, is not a study-effort estimate.
            if subject_level or abs(effort - PLACEHOLDER_EFFORT_HOURS) < 1e-9:
                effort_source = "placeholder"
        if max_marks > 0:
            err = max(0.0, min(1.0, (max_marks - score) / max_marks))
        else:
            err = num(hist_err, 0.5)
        gain = exam_marks * max(0.0, TARGET_MASTERY - mastery) / 100.0
        factor = _time_factor(days, exam_marks, mastery, err, exam)
        n = int(num(t.get("n"), 0)) or sum(1 for q in questions if str(q.get("topic")) == name)
        not_full = n - int(num(t.get("full"), 0))
        boosted = strategy_mode_for(days) == "revision" and (name in confused_topics or not_full >= 2)
        if boosted:
            factor *= REVISION_BOOST
        refs = [int(q) for q in t.get("questions") or [] if isinstance(q, (int, float))] or [
            int(q.get("question")) for q in questions if str(q.get("topic")) == name and isinstance(q.get("question"), int)
        ]
        own = [q for q in questions if str(q.get("topic")) == name]
        diag_action = _diagnosis_action(_group_stats(own)) if own else None
        lost = [q for q in own if isinstance(q.get("question"), int)
                and num(q.get("estimated_marks")) < num(q.get("max_marks")) and _kind(q) != "bonus"]
        # Wrong answers first; a topic to learn (mostly skipped) cites its blanks first.
        blank_first = diag_action == "learn"
        cite = [int(q["question"]) for q in sorted(
            lost, key=lambda q: ((_kind(q) == "blank") != blank_first, q["question"]))]
        rows.append(
            {
                "topic": name,
                "subject": subject,
                "chapter": chapter,
                "mastery": round(mastery, 1),
                "exam_marks": round(exam_marks, 2),
                "gain_marks": round(gain, 2),
                # The level gain_marks and effort_hours refer to (never the window's partial step).
                "target_mastery": round(max(mastery, TARGET_MASTERY), 1),
                "effort_hours": round(effort, 2),
                "time_factor": round(factor, 3),
                "roi": round(gain * factor / effort, 3),
                "allocated_hours": 0.0,
                "rank": None,
                "question_refs": sorted(set(refs)),
                "minutes": 0,
                "_mapped": row is not None,
                "_confidence": confidence,
                "_n": n,
                "_err": err,
                "_boosted": boosted,
                "_lost": max(0.0, max_marks - score),
                "_max_marks": max_marks,
                "_ocr_mean": ocr_mean,
                "_exact": mastery,
                "_subject_level": subject_level,
                "_effort_source": effort_source,
                "_cite": cite,
                "_diag_action": diag_action,
            }
        )
    return rows


def _rank_key(mode: str):
    if mode == "broad":
        return lambda r: (-r["gain_marks"], -r["roi"], r["topic"])
    return lambda r: (-r["roi"], -r["gain_marks"], r["topic"])


def _mode_filter(
    eligible: list[dict[str, Any]], keep, reason, rescue_key
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Apply a mode's exclusion rule. When it would leave fewer than RESCUE_SIZE topics (e.g. an
    at-risk student with every topic below 40% two weeks out), the best excluded candidates by
    rescue_key stay in (marked _rescued) so a struggling student is never left with nothing to do."""
    kept = [r for r in eligible if keep(r)]
    dropped = [r for r in eligible if not keep(r)]
    rescued: list[dict[str, Any]] = []
    if len(kept) < RESCUE_SIZE and dropped:
        rescued = sorted(dropped, key=rescue_key)[: RESCUE_SIZE - len(kept)]
        for r in rescued:
            r["_rescued"] = True
    rescued_ids = {id(r) for r in rescued}
    deprioritised = [{"topic": r["topic"], "reason": reason(r)} for r in dropped if id(r) not in rescued_ids]
    return kept + rescued, deprioritised


def _select_focus(rows: list[dict[str, Any]], mode: str, days: int | None, study_hours: float) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    days_text = _days_text(days)
    eligible = [r for r in rows if r["gain_marks"] > 0]
    deprioritised: list[dict[str, str]] = []
    if mode == "revision":
        eligible, deprioritised = _mode_filter(
            eligible,
            keep=lambda r: r["effort_hours"] <= study_hours / 3 and r["mastery"] >= FOUNDATIONAL_MASTERY,
            reason=lambda r: (
                f"No large new topics this close to the exam ({days_text}): mastery {_g(r['mastery'], 1)}%, "
                f"{_g(r['exam_marks'])} exam marks, needs ~{_g(r['effort_hours'])} h "
                f"(over a third of {_g(study_hours)} h or below {_g(FOUNDATIONAL_MASTERY)}% mastery)."
            ),
            rescue_key=lambda r: (r["effort_hours"] > study_hours / 3, -r["roi"], r["topic"]),
        )
    elif mode == "consolidation":
        eligible, deprioritised = _mode_filter(
            eligible,
            keep=lambda r: r["mastery"] >= CONSOLIDATION_MIN_MASTERY,
            reason=lambda r: (
                f"Mastery {_g(r['mastery'], 1)}% is below {_g(CONSOLIDATION_MIN_MASTERY)}% - too little time "
                f"to secure it ({days_text}; {_g(r['exam_marks'])} exam marks). Protect marks in stronger topics."
            ),
            rescue_key=lambda r: (-r["mastery"], -r["roi"], r["topic"]),
        )

    ranked = sorted(eligible, key=_rank_key(mode))
    if mode == "broad":
        reserved: list[dict[str, Any]] = []
        seen_subjects: set[str] = set()
        for r in ranked:
            if r["subject"] not in seen_subjects:
                seen_subjects.add(r["subject"])
                reserved.append(r)
        reserved = reserved[:FOCUS_SIZE]
        rest = [r for r in ranked if r not in reserved]
        focus = sorted(reserved + rest[: FOCUS_SIZE - len(reserved)], key=_rank_key(mode))
    else:
        focus = ranked[:FOCUS_SIZE]
    for position, r in enumerate(ranked, start=1):
        if r in focus:
            continue
        deprioritised.append({
            "topic": r["topic"],
            "reason": (
                f"Ranked #{position} - outside this week's top {FOCUS_SIZE} ({MODE_RULE[mode].split(';')[0]}); "
                f"mastery {_g(r['mastery'], 1)}%, {_g(r['exam_marks'])} exam marks, ROI {r['roi']:.2f}, {days_text}. "
                "Revisit once P1-P3 reach target."
            ),
        })
    return focus, deprioritised


DIAGNOSIS_PLAN_ACTION = {"learn": "learn", "drill": "drill", "review": "maintain"}


def _action(row: dict[str, Any], mode: str, in_focus: bool) -> str:
    """Broad mode follows the topic's diagnosis (skipped -> learn, wrong answers -> drill, 70%+ ->
    maintain), so the plan says what the subject card and the focus list say; the shorter horizons
    keep their time-driven action (focused drill, revision fix errors, consolidation maintain)."""
    if in_focus:
        if mode == "broad":
            diag = row.get("_diag_action")
            if diag in DIAGNOSIS_PLAN_ACTION:
                return DIAGNOSIS_PLAN_ACTION[diag]
            return "learn" if row["mastery"] < FOUNDATIONAL_MASTERY else "drill"
        return {"focused": "drill", "revision": "fix_errors", "consolidation": "maintain"}[mode]
    return "maintain" if row["mastery"] >= TARGET_MASTERY else "none"


def _window_hours(study_hours: float, days: int | None) -> float:
    """Study hours before the next checkpoint: the weekly budget, or days/7 of it when the exam is
    under a week away (at least one day's worth)."""
    if days is not None and days < 7:
        return round(study_hours * max(1, days) / 7.0, 1)
    return float(study_hours)


def _allocate(focus: list[dict[str, Any]], study_hours: float) -> float:
    """Split the window's hours over the focus topics in half-hour steps, never above a topic's
    effort. Pass 1 gives every focus topic an equal share (so no ranked topic is left at 0 h with a
    positive projected gain); pass 2 tops up in rank order. Returns the unallocated hours."""
    remaining = float(study_hours)
    for row in focus:
        row["allocated_hours"] = 0.0
    if not focus:
        return round(max(0.0, remaining), 2)
    share = math.floor(remaining / len(focus) * 2) / 2
    for row in focus:
        hours = math.floor(min(row["effort_hours"], share, remaining) * 2) / 2
        row["allocated_hours"] = max(0.0, hours)
        remaining -= row["allocated_hours"]
    for row in focus:
        extra = math.floor(min(row["effort_hours"] - row["allocated_hours"], remaining) * 2) / 2
        if extra > 0:
            row["allocated_hours"] += extra
            remaining -= extra
    return round(max(0.0, remaining), 2)


def _ranges(row: dict[str, Any]) -> None:
    """gain +/- a confidence spread. The high end can never pass what is left to win: the exam
    marks above the current mastery, and for a whole-subject topic the marks this paper still had
    on offer (max - score). gain_low >= 0."""
    gain = row["gain_marks"]
    spread = (1.0 - max(0.0, min(1.0, row["_confidence"]))) * gain
    if row["_n"] <= 1 or row["_ocr_mean"] is None or row["_ocr_mean"] < 0.9:
        spread *= 1.5
    cap = row["exam_marks"] * (100.0 - row["_exact"]) / 100.0
    if row["_subject_level"] and row["_max_marks"] > 0:
        cap = min(cap, row["_lost"])
    row["gain_low"] = round(max(0.0, gain - spread), 2)
    row["gain_high"] = round(max(gain, min(gain + spread, cap)), 2)


def _quadrants(rows: list[dict[str, Any]], days: int | None) -> float:
    top = max((r["roi"] for r in rows), default=0.0)
    days_text = _days_text(days)
    for r in rows:
        weak = r["mastery"] < WEAK_MASTERY
        high = top > 0 and r["roi"] >= HIGH_ROI_SHARE * top
        r["quadrant"] = (
            ("priority_focus" if weak else "maintain") if high else ("deprioritise" if weak else "no_action")
        )
        r["quadrant_reason"] = (
            f"Mastery {r['mastery']:.1f}% ({'weak, below' if weak else 'strong, at or above'} {_g(WEAK_MASTERY)}%); "
            f"return {_g(r['roi'], 1)} is {'at least' if high else 'below'} half the top return {_g(top, 1)} "
            f"({'high' if high else 'low'} return); {_g(r['exam_marks'])} exam marks; {days_text}."
        )
    return top


def _effort_flags(
    rows: list[dict[str, Any]], focus: list[dict[str, Any]], top: float, exam: str, days: int | None
) -> list[dict[str, str]]:
    flags = []
    days_text = _days_text(days)
    cutoff = _lower_third_marks(exam)
    first = focus[0]["topic"] if focus else None
    for r in rows:
        if r["mastery"] >= OVER_INVEST_MASTERY and cutoff > 0 and r["exam_marks"] <= cutoff:
            target = f"move the hours to #1 {first}" if first and first != r["topic"] else "move the hours to weaker topics"
            flags.append({
                "topic": r["topic"],
                "kind": "over_investing",
                "message": (
                    f"Mastery {_g(r['mastery'], 1)}% on a {_g(r['exam_marks'])}-mark chapter (bottom third of the "
                    f"{_matrix_label(exam).lower()}, <= {_g(cutoff)} marks; {days_text}): maintain with a 20-minute weekly "
                    f"refresher; {target}."
                ),
            })
        elif r["mastery"] < WEAK_MASTERY and top > 0 and r["roi"] < LOW_RETURN_SHARE * top:
            flags.append({
                "topic": r["topic"],
                "kind": "low_marginal_return",
                "message": (
                    f"Mastery {_g(r['mastery'], 1)}% but ROI {r['roi']:.2f} is under a quarter of the top ROI "
                    f"{top:.2f} ({_g(r['exam_marks'])} exam marks, ~{_g(r['effort_hours'])} h, {days_text}): "
                    "defer until P1-P3 reach target."
                ),
            })
    return flags


def _projected(rows: list[dict[str, Any]], focus: list[dict[str, Any]], current: float) -> dict[str, Any]:
    weight = sum(r["_max_marks"] for r in rows)
    delta = low = high = 0.0
    if weight > 0:
        for r in focus:
            # Credit this window's share of the gap: allocated / effort hours of the way to target.
            share = min(1.0, r["allocated_hours"] / r["effort_hours"]) if r["effort_hours"] > 0 else 0.0
            # Unrounded mastery: 3 subjects at 85% of 720 project to exactly 85.0, never 84.9.
            improvement = share * max(0.0, max(r["_exact"], TARGET_MASTERY) - r["_exact"])
            gain = r["gain_marks"]
            ratio_low = r["gain_low"] / gain if gain > 0 else 1.0
            ratio_high = r["gain_high"] / gain if gain > 0 else 1.0
            delta += r["_max_marks"] * improvement
            low += r["_max_marks"] * improvement * ratio_low
            high += r["_max_marks"] * improvement * ratio_high
        delta, low, high = delta / weight, low / weight, high / weight
    return {
        "current": round(current, 1),
        "expected": round(min(100.0, current + delta), 1),
        "low": round(min(100.0, current + low), 1),
        "high": round(min(100.0, current + high), 1),
        "scale_max": 100.0,
        "label": PROJECTION_LABEL,
    }


def _blocks(minutes: int) -> list[int]:
    """Split minutes (multiple of 30) into 30-60 minute blocks."""
    out = []
    while minutes > 0:
        size = 60 if minutes >= 60 else 30
        out.append(size)
        minutes -= size
    return out


def _round30(minutes: float) -> int:
    return int(math.ceil(max(0.0, minutes) / 30.0)) * 30


def _duration(minutes: int | float) -> str:
    """345 -> '5 h 45 min', 45 -> '45 min', 120 -> '2 h'."""
    minutes = int(round(max(0.0, float(minutes))))
    hours, rest = divmod(minutes, 60)
    if not hours:
        return f"{rest} min"
    return f"{hours} h" + (f" {rest} min" if rest else "")


def _block_note(row: dict[str, Any], activity: str) -> str:
    # The 3 questions to start from (blanks first for a topic to learn, else wrong answers first);
    # the full list lives in question_refs, never in prose.
    refs = _qrefs(row.get("_cite") or row.get("question_refs") or [], 3)
    if activity == "review" and row.get("mastery", 100.0) < WEAK_MASTERY:
        # A weak topic's later review day is spaced recall of the week's work, not maintenance.
        return f"Spaced recall: redo this week's {_short_topic(row['topic'])} questions without notes"
    base = ACTIVITY_NOTES.get(activity, ACTIVITY_NOTES["review"])
    return f"{base} ({refs})" if refs and activity != "review" else base


def _calendar(
    rows: list[dict[str, Any]], focus: list[dict[str, Any]], days: int | None, start: date
) -> list[dict[str, Any]]:
    """7 days (or days_to_exam when 1-6): study days of 30-60 minute blocks from the allocated
    hours, then a 45-minute checkpoint mini-test. Rules: at most 2 topics a day; at most 1 heavy
    (mastery < 40%) topic a day, paired with a maintenance topic; a heavy topic never on two
    consecutive days; subjects interleaved. Topics with the most minutes still to place per
    remaining slot go first, so a large heavy topic is spread over alternate days."""
    n_days = 7 if days is None or days >= 7 else max(1, days)
    has_checkpoint = n_days >= 2
    study_days = n_days - 1 if has_checkpoint else n_days
    remaining = {r["topic"]: _round30(r["allocated_hours"] * 60) for r in focus if r["allocated_hours"] > 0}
    # Quadrant rule: while a priority_focus topic is in the plan, a secure topic (no_action /
    # maintain) gets at most ONE 30-minute refresher block all week - never more than a weak topic.
    light = (
        {r["topic"] for r in rows if r.get("quadrant") in LIGHT_QUADRANTS}
        if any(r.get("quadrant") == "priority_focus" for r in focus) else set()
    )
    for topic in light & set(remaining):
        remaining[topic] = min(remaining[topic], 30)
    placed_light: set[str] = set()
    heavy = {r["topic"] for r in rows if r["mastery"] < FOUNDATIONAL_MASTERY}
    by_topic = {r["topic"]: r for r in rows}
    order = {r["topic"]: i for i, r in enumerate(focus)}
    secure = [r for r in rows if r["topic"] not in heavy and r["mastery"] >= WEAK_MASTERY]
    maintenance = sorted(
        secure or [r for r in rows if r["topic"] not in heavy],
        key=lambda r: (r["topic"] in remaining, -r["mastery"], r["topic"]),
    )

    def activity_of(row: dict[str, Any]) -> str:
        return ACTION_ACTIVITY.get(row.get("action") or "none", "review")

    calendar: list[dict[str, Any]] = []
    prev_heavy: str | None = None
    prev_subjects: set[str] = set()
    rotation = 0
    for day in range(1, study_days + 1):
        days_left = study_days - day + 1

        def need(topic: str) -> float:
            slots = math.ceil(days_left / 2) if topic in heavy else days_left
            return remaining[topic] / max(1, slots)

        avail = [t for t in remaining if remaining[t] > 0 and t != prev_heavy]
        plan: list[tuple[dict[str, Any], int, str]] = []  # (row, minutes, activity) per topic
        if avail:
            primary = max(
                avail, key=lambda t: (need(t), by_topic[t]["subject"] not in prev_subjects, -order[t])
            )
            # A heavy primary is paired with a maintenance topic, never with a second study topic.
            others = [] if primary in heavy else [t for t in avail if t != primary]
            secondary = (
                max(others, key=lambda t: (
                    by_topic[t]["subject"] != by_topic[primary]["subject"], need(t), -order[t]
                ))
                if others else None
            )
            partner = None
            if secondary is None and primary in heavy:
                partner = next(
                    (r for r in maintenance if r["topic"] != primary and r["topic"] not in placed_light), None
                )
            reserve = 30 if (secondary is not None or partner is not None) else 0
            p_minutes = min(remaining[primary], max(30, _round30(need(primary))), MAX_DAY_MINUTES - reserve)
            plan.append((by_topic[primary], p_minutes, activity_of(by_topic[primary])))
            remaining[primary] -= p_minutes
            if secondary is not None:
                s_minutes = min(remaining[secondary], max(30, _round30(need(secondary))), MAX_DAY_MINUTES - p_minutes)
                if s_minutes > 0:
                    plan.append((by_topic[secondary], s_minutes, activity_of(by_topic[secondary])))
                    remaining[secondary] -= s_minutes
            elif partner is not None:
                plan.append((partner, 30, "review"))
                if partner["topic"] in light and partner["topic"] in remaining:
                    remaining[partner["topic"]] = 0  # its one refresher block this week
        else:
            pool = [r for r in maintenance if r["topic"] not in placed_light] if any(remaining.values()) else []
            if not pool:
                pool = [r for r in (focus or maintenance) if r["topic"] not in placed_light]
            pool = [r for r in pool if r["topic"] != prev_heavy]  # a heavy topic never on consecutive days
            if pool:
                row = pool[rotation % len(pool)]
                rotation += 1
                plan.append((row, 30, "review"))
        placed_light.update(row["topic"] for row, _m, _a in plan if row["topic"] in light)

        blocks: list[dict[str, Any]] = []
        groups = [[(row, m, activity) for m in _blocks(minutes)] for row, minutes, activity in plan]
        for i in range(max((len(g) for g in groups), default=0)):  # interleave the two topics
            for group in groups:
                if i < len(group):
                    row, minutes, activity = group[i]
                    if activity != "review" or row["topic"] in remaining:
                        note = _block_note(row, activity)
                    elif any(remaining.values()) and prev_heavy and not avail:
                        note = "Rest day for the heavy topic: maintenance recall only"
                    elif len(plan) > 1:
                        note = "Maintenance pairing: keep a secure topic warm (5 mixed questions)"
                    else:
                        note = "Spaced review of the week's work (5 mixed questions)"
                    blocks.append({"topic": row["topic"], "minutes": minutes, "activity": activity, "note": note})
        today = [row["topic"] for row, _m, _a in plan]
        prev_heavy = next((t for t in today if t in heavy and t in remaining), None)
        prev_subjects = {by_topic[t]["subject"] for t in today if t in by_topic}
        calendar.append({"day": day, "date": (start + timedelta(days=day - 1)).isoformat(), "blocks": blocks})
    if has_checkpoint:
        names = ", ".join(r["topic"] for r in focus) or "all assessed topics"
        calendar.append({
            "day": n_days,
            "date": (start + timedelta(days=n_days - 1)).isoformat(),
            "blocks": [{
                "topic": "Checkpoint mini-test",
                "minutes": CHECKPOINT_MINUTES,
                "activity": "checkpoint",
                "note": f"{CHECKPOINT_MINUTES}-minute mini-test on this week's topics ({names}); target ≥4/5 per topic.",
            }],
        })
    return calendar


def _roadmap(focus: list[dict[str, Any]], rows: list[dict[str, Any]], days: int | None) -> list[dict[str, Any]]:
    labels = [f"P{i} {r['topic']}" for i, r in enumerate(focus[:3], start=1)]
    p1 = labels[0] if labels else "the weakest topic"
    rest = " and ".join(labels[1:3]) if len(labels) > 1 else "the next weakest topics"
    all_p = " / ".join(labels) if labels else "the priority topics"
    secure = [r["topic"] for r in sorted(rows, key=lambda r: -r["mastery"]) if r["mastery"] >= WEAK_MASTERY][:2]
    secure_text = ", ".join(secure) if secure else "the secure topics"
    days_text = _days_text(days)

    def applicable(start: int) -> bool:
        return days is None or days >= start

    return [
        {
            "horizon": "7",
            "title": "Initial diagnostic correction",
            "days_label": "Days 1-7",
            "tasks": [
                f"Correct the diagnosed errors in {p1} from the trigger questions",
                f"Targeted practice on {rest}",
                "Teacher-administered fresh mixed checkpoint at the end of the week",
            ],
            "checkpoint": "Measure correct/attempted on distinct new items per topic; flag unreviewed teacher-key disagreements.",
            "condition": f"Applies now ({days_text}); adjusted to the actual exam date.",
            "applicable": True,
        },
        {
            "horizon": "30",
            "title": "Four-week consolidation",
            "days_label": "Days 8-30",
            "tasks": [
                f"Rotate {all_p} lessons with corrected explanations",
                "Weekly distinct-item mini-tests with dates and question IDs",
                f"Keep {secure_text} warm with a short weekly refresher",
                "Teacher reviews error causes from worked steps only",
            ],
            "checkpoint": "Track new-item accuracy by topic, not repeated same answers.",
            "condition": f"Only if at least 8 days remain before the exam ({days_text}).",
            "applicable": applicable(8),
        },
        {
            "horizon": "60",
            "title": "Transfer across formats",
            "days_label": "Days 31-60",
            "tasks": [
                "Mixed-topic novel questions across every assessed subject",
                "Cross-check diagram and calculation reasoning",
                "Compare only blueprint-equated assessments",
                "Re-rank the priorities from new comparable evidence",
            ],
            "checkpoint": "At least two comparable follow-up assessments per priority topic.",
            "condition": f"Only if at least 31 days remain before the exam ({days_text}).",
            "applicable": applicable(31),
        },
        {
            "horizon": "90",
            "title": "Syllabus consolidation",
            "days_label": "Days 61-90",
            "tasks": [
                "Educator-calibrated full-syllabus tests",
                "Retest every remaining weak cluster",
                "Re-check the topic weightage and study-time estimates against past papers before using the projections",
                "Prepare the final targeted revision from the evidence",
            ],
            "checkpoint": "Comparable test progression and documented revision priorities.",
            "condition": f"Only if at least 61 days remain before the exam ({days_text}).",
            "applicable": applicable(61),
        },
    ]


def _mastery_term(row: dict[str, Any]) -> str:
    """The mastery the engine used: 2 decimals when it is the unrounded score / max (35.56 for 64/180),
    so the arithmetic reproduces the ROI exactly."""
    exact = row.get("_exact", row["mastery"])
    return _g(exact, 2) if abs(exact - row["mastery"]) > 1e-9 else _g(row["mastery"], 1)


def _explanation(row: dict[str, Any] | None, mode: str, days: int | None) -> dict[str, Any] | None:
    if row is None:
        return None
    rule = TIME_FACTOR_RULE[mode if days is not None else None]
    boost = f" incl. x{REVISION_BOOST:g} repeated-error boost" if row["_boosted"] else ""
    return {
        "topic": row["topic"],
        "formula": (
            f"ROI = exam marks × ({_g(TARGET_MASTERY)} − mastery)/100 × time factor ÷ effort hours; "
            f"time factor {rule}{boost}; {_days_text(days)}."
        ),
        "arithmetic": (
            f"{_g(row['exam_marks'])} marks × ({_g(TARGET_MASTERY)} − {_mastery_term(row)})/100 × "
            f"{_g(row['time_factor'], 3)} ÷ {_g(row['effort_hours'])} h = {_g(row['roi'], 1)} "
            f"(mastery {row['mastery']:.1f}%, {_g(row['exam_marks'])} exam marks, {_days_text(days)})"
        ),
        "inputs": {
            "exam_marks": row["exam_marks"],
            "mastery": row["mastery"],
            "target_mastery": TARGET_MASTERY,
            "time_factor": row["time_factor"],
            "effort_hours": row["effort_hours"],
            "roi": row["roi"],
        },
    }


def _date_words(iso: str) -> str:
    """'2027-05-02' -> '2 May 2027' (the report's date format); anything else unchanged."""
    try:
        day = date.fromisoformat(str(iso)[:10])
    except ValueError:
        return str(iso)
    return f"{day.day} {day:%b %Y}"


def _strategy(mode: str, days: int | None, exam: str, exam_date: str | None, assumed: bool, study_hours: float) -> tuple[str, str]:
    title, text = STRATEGY_TEXT[mode]
    when = f"{exam} on {_date_words(exam_date)}{' (assumed date)' if assumed else ''}" if exam_date else exam
    if days is None:
        return f"Exam date unknown · {title}", (
            f"{text} No usable exam date for {exam}: the focused rule is used with time factor 1. "
            f"Rule: {MODE_RULE['focused']}. Budget {_g(study_hours)} h this week."
        )
    return f"{days} days left · {title}", (
        f"{text} {marking.plural(days, 'day')} to {when}. Rule: {MODE_RULE[mode]}. "
        f"Budget {_g(study_hours)} h this week."
    )


def _plan(
    topics: list[dict[str, Any]],
    questions: list[dict[str, Any]],
    confusions: list[dict[str, Any]],
    *,
    current_pct: float,
    batch: Batch | None,
    days: int | None,
    exam_date: str | None,
    assumed: bool,
    study_hours: float,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """(StudyPlan dict, engine rows incl. private keys)."""
    settings = get_settings()
    exam = (getattr(batch, "exam", None) or settings.default_exam) if batch is not None else settings.default_exam
    matrix = load_matrix(exam) or load_matrix("NEET") or {}
    mode = strategy_mode_for(days) or "focused"
    rows = _plan_rows(topics, questions, confusions, exam=exam, days=days, ocr_mean=_ocr_mean(questions))
    focus, deprioritised = _select_focus(rows, mode, days, study_hours)
    # Hours until the next checkpoint: the weekly budget, pro-rated when the exam is under 7 days away.
    window_hours = _window_hours(study_hours, days)
    _allocate(focus, window_hours)
    focus_ids = {id(r) for r in focus}
    for rank, r in enumerate(focus, start=1):
        r["rank"] = rank
    for r in rows:
        in_focus = id(r) in focus_ids
        r["action"] = _action(r, mode, in_focus)
        _ranges(r)
    top = _quadrants(rows, days)
    ordered = focus + sorted((r for r in rows if id(r) not in focus_ids), key=_rank_key(mode))
    title, text = _strategy(mode, days, exam, exam_date, assumed, study_hours)
    rescued = [r["topic"] for r in focus if r.get("_rescued")]
    if rescued:
        cut = (
            f"above a third of {_g(study_hours)} h or below {_g(FOUNDATIONAL_MASTERY)}% mastery"
            if mode == "revision" else f"below {_g(CONSOLIDATION_MIN_MASTERY)}% mastery"
        )
        text += (
            f" Fewer than {RESCUE_SIZE} topics pass the cut-off ({cut}), so {', '.join(rescued)} "
            f"{'stays' if len(rescued) == 1 else 'stay'} in the plan as the most workable; review with the teacher."
        )
    calendar = _calendar(rows, focus, days, ist_today())
    # The one planned-time number: what the weekly calendar actually schedules.
    minutes: Counter[str] = Counter()
    for day in calendar:
        for block in day["blocks"]:
            minutes[block["topic"]] += int(block["minutes"])
    for r in rows:
        r["minutes"] = int(minutes.get(r["topic"], 0))
    planned_total = sum(minutes.values())
    window = f"Next {_g(window_hours, 1)} h" + (
        f" ({_days_text(days)}; {_g(study_hours)} h/week pro-rated)" if window_hours < study_hours else ""
    )
    by_rank = sorted((r for r in rows if r["minutes"] > 0),
                     key=lambda r: (r["rank"] is None, r["rank"] or 0, -r["minutes"], r["topic"]))
    parts = [f"{_short_topic(r['topic'])} {r['minutes']} min" for r in by_rank]
    if minutes.get("Checkpoint mini-test"):
        parts.append(f"checkpoint {minutes['Checkpoint mini-test']} min")
    open_minutes = int(round(window_hours * 60)) - planned_total
    # One planned-time format everywhere: '255 min (4 h 15 min)'.
    planned_text = f"the calendar plans {planned_total} min" + (
        f" ({_duration(planned_total)})" if planned_total >= 60 else "")
    if focus and parts:
        note = f"{window}: {planned_text} - " + " · ".join(parts)
        if open_minutes >= 30:
            note += f"; the other {_duration(open_minutes)} is open for mixed timed practice"
        note += "."
    elif any(r["mastery"] < TARGET_MASTERY for r in rows):
        note = (f"{window}: mixed timed practice; the weaker topics are deferred (see deprioritised); "
                f"{planned_text}.")
    else:
        note = f"{window}: no topic below {_g(TARGET_MASTERY)}% - mixed timed practice; {planned_text}."
    public_keys = (
        "topic", "subject", "chapter", "mastery", "exam_marks", "gain_marks", "gain_low", "gain_high",
        "target_mastery", "effort_hours", "time_factor", "roi", "quadrant", "quadrant_reason", "action",
        "allocated_hours", "rank", "question_refs", "minutes",
    )

    def public(r: dict[str, Any]) -> dict[str, Any]:
        return {k: r[k] for k in public_keys}

    plan = {
        "calculation_version": CALCULATION_VERSION,
        "matrix_version": str(matrix.get("version") or "none"),
        "exam": exam,
        "exam_date": exam_date,
        "days_to_exam": days,
        "strategy_mode": mode,
        "strategy_title": title,
        "strategy_text": text,
        "study_hours": float(study_hours),
        "calibrated": False,
        "topics": [public(r) for r in ordered],
        "focus": [public(r) for r in focus],
        "deprioritised": deprioritised,
        "effort_flags": _effort_flags(rows, focus, top, exam, days),
        "projected_score": _projected(rows, focus, current_pct),
        "weekly_calendar": calendar,
        "roadmap": _roadmap(focus, rows, days),
        "explanation": _explanation(focus[0] if focus else None, mode, days),
        "allocation_note": note,
        "planned_minutes_total": int(planned_total),
    }
    return plan, rows


def _plan_inputs(
    result: EvaluationResult, rubric: Rubric | None, batch: Batch | None, days_override: int | None
) -> tuple[int | None, str | None, bool]:
    if days_override is not None:
        days = max(0, int(days_override))
        return days, (ist_today() + timedelta(days=days)).isoformat(), False
    exam_date, assumed = exam_date_for(batch)
    return _days_to_exam(batch), exam_date, assumed


def build_study_plan(
    *,
    result: EvaluationResult,
    rubric: Rubric,
    batch: Batch,
    days_to_exam: int | None = None,
    study_hours: float | None = None,
) -> dict[str, Any]:
    """A StudyPlan dict (engine v2). days_to_exam / study_hours override the batch date and
    STUDY_HOURS_PER_WEEK (what-if planning); everything is deterministic."""
    plan, _rows = _study_plan_with_rows(
        result=result, rubric=rubric, batch=batch, days_override=days_to_exam, study_hours=study_hours
    )
    return plan


def _study_plan_with_rows(
    *, result: EvaluationResult, rubric: Rubric | None, batch: Batch | None,
    days_override: int | None = None, study_hours: float | None = None,
    questions: list[dict[str, Any]] | None = None, topics: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    hours = float(study_hours if study_hours is not None else get_settings().default_study_hours)
    hours = max(1.0, min(80.0, hours))
    questions = questions if questions is not None else _question_items(result)
    topics = topics if topics is not None else _topic_items(result, questions, rubric)
    days, exam_date, assumed = _plan_inputs(result, rubric, batch, days_override)
    return _plan(
        topics, questions, _confusion_items(result),
        current_pct=_exact_pct(result), batch=batch, days=days, exam_date=exam_date, assumed=assumed,
        study_hours=hours,
    )


# --------------------------------------------------------------------------- #
# Result extras
# --------------------------------------------------------------------------- #
def _strongest_weakest(topics: list[dict[str, Any]]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    if not topics:
        return None, None
    strongest = min(topics, key=lambda t: (-num(t.get("mastery")), -num(t.get("max_marks")), str(t.get("topic"))))
    weakest = min(
        topics,
        key=lambda t: (num(t.get("mastery")), -(num(t.get("max_marks")) - num(t.get("score"))), str(t.get("topic"))),
    )
    return strongest, weakest


def _frac(t: dict[str, Any]) -> str:
    return f"{_g(num(t.get('score')))}/{_g(num(t.get('max_marks')))}"


# --------------------------------------------------------------------------- #
# Student report redesign: one number, one formula, one format
# --------------------------------------------------------------------------- #
MINUS = "−"
BAND_LABELS = {"on_track": "On track", "needs_attention": "Needs attention", "at_risk": "At risk"}
BAND_CUTS = (("at_risk", 0.0, URGENCY_AT_RISK), ("needs_attention", URGENCY_AT_RISK, URGENCY_ON_TRACK),
             ("on_track", URGENCY_ON_TRACK, 100.0))
NO_CHAPTERS_REASON = "Chapter breakdown is not available for this paper yet."
MAX_FOCUS_ROWS = 5
MAX_FOCUS_REFS = 6
NUMBER_WORDS = {2: "Both", 3: "All three", 4: "All four", 5: "All five"}


def pct1(score: float, total: float) -> str:
    """'55.8%': always 1 decimal, always from the unrounded ratio."""
    return f"{(score / total * 100.0 if total else 0.0):.1f}%"


def _m(value: float) -> str:
    """Marks: whole when whole ('402'), else up to 2 decimals ('30.6'); real minus sign."""
    text = _g(abs(float(value)), 2)
    return f"{MINUS}{text}" if float(value) < 0 and text != "0" else text


def _qrefs(numbers: list[int], limit: int) -> str:
    return ", ".join(f"Q{n}" for n in numbers[:limit])


def _negative_marking(questions: list[dict[str, Any]], rubric: Rubric | None) -> bool:
    """The paper has negatively-marked MCQs (from the rubric policy; else any penalty applied)."""
    content = rubric.content if rubric is not None and isinstance(rubric.content, dict) else None
    if content:
        policy = marking.policy_for(content)
        for rq in _rubric_questions(rubric):
            if marking.question_type(rq) == "mcq" and not marking.is_bonus(rq):
                if num(marking.question_policy(rq, policy).get("negative_marks")) > 0:
                    return True
    return any(num(q.get("penalty")) > 0 for q in questions)


def _right_answer_marks(questions: list[dict[str, Any]]) -> float | None:
    """The usual marks of one right answer on this paper: the modal max_marks of the non-bonus MCQs
    (of every non-bonus question on a written paper)."""
    for mcq_only in (True, False):
        marks = Counter(num(q.get("max_marks")) for q in questions
                        if (not mcq_only or q.get("question_type") == "mcq") and _kind(q) != "bonus"
                        and num(q.get("max_marks")) > 0)
        if marks:
            return max(marks, key=lambda v: (marks[v], v))
    return None


def score_band(
    questions: list[dict[str, Any]], *, urgency: str, total_score: float, total_marks: float,
    batch: Batch | None = None, batch_median: float | None = None,
) -> dict[str, Any] | None:
    """ScoreBand: the urgency band (one band system), the bullet-chart cut points at 55% / 70% of the
    total, the target (a batch target when one is set, else the On track line) and the gap to it."""
    if total_marks <= 0:
        return None
    batch_target = num(getattr(batch, "target_pct", None), 0.0) if batch is not None else 0.0
    target_pct = batch_target if 0 < batch_target <= 100 else URGENCY_ON_TRACK
    target_marks = total_marks * target_pct / 100.0
    to_target = max(0.0, target_marks - total_score)
    per_right = _right_answer_marks(questions)
    return {
        "key": urgency,
        "label": BAND_LABELS[urgency],
        "pct": round(total_score / total_marks * 100.0, 1),
        "thresholds": [
            {"key": key, "label": BAND_LABELS[key], "from_marks": round(total_marks * lo / 100.0, 2),
             "to_marks": round(total_marks * hi / 100.0, 2), "from_pct": lo, "to_pct": hi}
            for key, lo, hi in BAND_CUTS
        ],
        "target_marks": round(target_marks, 2),
        "target_pct": round(target_pct, 1),
        "target_source": "batch_target" if 0 < batch_target <= 100 else "on_track_line",
        "marks_to_target": round(to_target, 2),
        "right_answers_to_target": max(0, math.ceil(to_target / per_right - 1e-9)) if per_right else 0,
        "batch_median_marks": batch_median,
    }


BATCH_MEDIAN_MIN_PEERS = 5
BatchMedianMemo = dict[tuple[int, int, bool], dict[int, float]]


def batch_median_marks(db: Session | None, sub: StudentSubmission | None, *,
                       memo: BatchMedianMemo | None = None) -> float | None:
    """Median total of the OTHER completed students on the same test in the same batch (demo rows
    only compare with demo rows); None below BATCH_MEDIAN_MIN_PEERS peers. An optional memo
    belongs to one read request and must not be reused after writes."""
    if db is None or sub is None or getattr(sub, "id", None) is None:
        return None
    if not visibility.is_staff_visible(sub) or (sub.result is not None and attempt_scope.is_partial_result(sub.result)):
        return None
    key = (sub.rubric_id, sub.batch_id, bool(sub.is_demo))
    scores = memo.get(key) if memo is not None else None
    if scores is None:
        peers = db.execute(
            select(StudentSubmission.id, EvaluationResult.total_score, EvaluationResult.question_evaluations)
            .join(StudentSubmission, EvaluationResult.submission_id == StudentSubmission.id)
            .where(
                StudentSubmission.rubric_id == sub.rubric_id,
                StudentSubmission.batch_id == sub.batch_id,
                StudentSubmission.status == SubmissionStatus.COMPLETED,
                StudentSubmission.is_demo == bool(sub.is_demo),
                visibility.staff_visible_clause(),
                EvaluationResult.total_score.is_not(None),
            )
        ).all()
        scores = {sid: float(score) for sid, score, questions in peers
                  if not attempt_scope.is_partial_counts(outcome_counts(questions))}
        if memo is not None:
            memo[key] = scores
    values = [score for sid, score in scores.items() if sid != sub.id]
    return round(float(median(values)), 2) if len(values) >= BATCH_MEDIAN_MIN_PEERS else None


def _chapter_level(topics: list[dict[str, Any]]) -> bool:
    """A named chapter remains a chapter even when this test covers only one."""
    return any(norm(t.get("topic")) != norm(t.get("subject")) for t in topics)


def _area_rows(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None, level: str,
    target: float = TARGET_MASTERY,
) -> list[dict[str, Any]]:
    """One stats row per subject or per chapter (topic), with name / subject / anchor and the
    marks to reach `target`% on this paper."""
    rows: list[dict[str, Any]] = []
    if level == "chapter":
        subject_of = {str(t.get("topic")): str(t.get("subject") or "General") for t in topics}
        groups: dict[str, list[dict[str, Any]]] = {}
        for q in questions:
            groups.setdefault(str(q.get("topic") or "General"), []).append(q)
        for name, items in groups.items():
            rows.append({**_group_stats(items), "name": name, "subject": subject_of.get(name, "General"),
                         "kind": "topic"})
    else:
        for name, items in _subject_groups(topics, questions, rubric).items():
            rows.append({**_group_stats(items), "name": name, "subject": name, "kind": "subject"})
    for row in rows:
        row["gain"] = _gain(row, target)
        row["anchor"] = f"focus-{_slug(row['name'])}"
    return rows


def focus_target(band: dict[str, Any] | None) -> tuple[float, str]:
    """(target %, its name) for the focus list, the gain insight and the student summary - the
    score card's target, so the report has one target: the On track line (or the batch target)
    while the student is below it, else the 85% stretch target."""
    if band and num(band.get("marks_to_target")) > 0 and 0 < num(band.get("target_pct")) <= 100:
        return num(band["target_pct"]), ("your target" if band.get("target_source") == "batch_target"
                                          else BAND_LABELS["on_track"])
    return TARGET_MASTERY, "stretch"


def _route(ranked: list[dict[str, Any]], need: float, limit: int = MAX_FOCUS_ROWS) -> tuple[list[dict[str, Any]], bool]:
    """The fewest areas (largest gain first, at most `limit`) whose gains cover `need` marks;
    (areas, reached)."""
    picked: list[dict[str, Any]] = []
    total = 0.0
    for row in ranked[:limit]:
        picked.append(row)
        total += row["gain"]
        if total >= need - 1e-9:
            return picked, True
    return picked, False


def _wrong_penalty(questions: list[dict[str, Any]], rubric: Rubric | None) -> float | None:
    """The usual marks deducted for one wrong MCQ answer (modal applied penalty, else the rubric
    policy); None without negative marking."""
    applied = Counter(num(q.get("penalty")) for q in questions if _kind(q) == "wrong" and num(q.get("penalty")) > 0)
    if applied:
        return max(applied, key=lambda v: (applied[v], v))
    content = rubric.content if rubric is not None and isinstance(rubric.content, dict) else None
    if content:
        policy = marking.policy_for(content)
        values = Counter(
            num(marking.question_policy(rq, policy).get("negative_marks")) for rq in _rubric_questions(rubric)
            if marking.question_type(rq) == "mcq" and not marking.is_bonus(rq))
        values = Counter({v: n for v, n in values.items() if v > 0})
        if values:
            return max(values, key=lambda v: (values[v], v))
    return None


def _attempts_insight(
    questions: list[dict[str, Any]], *, negative: bool, per_right: float | None = None,
    per_wrong: float | None = None,
) -> dict[str, Any]:
    st = _group_stats(questions)
    s, t = st["score"], st["max_marks"]
    r, w, bl, bn, a = st["right"], st["wrong"], st["blank"], st["bonus"], st["attempted"]
    p, blank_marks = st["penalty"], st["blank_marks"]
    refs = st["blank_refs"]
    blank_sizes = {num(q.get("max_marks")) for q in questions if _kind(q) == "blank"}
    blank_formula = (f"{bl} blank × {_m(blank_sizes.pop())} marks = {_m(blank_marks)}" if len(blank_sizes) == 1
                     else f"Sum of the marks of the {bl} blank questions = {_m(blank_marks)}")
    figures = [
        {"key": "blank", "label": "Questions left blank", "value": float(bl), "unit": "questions",
         "formula": f"{bl} of {st['scorable']} scorable questions had no answer marked"
                    + (f" ({marking.plural(bn, 'bonus question')} excluded)" if bn else "")},
        {"key": "blank_marks", "label": "Marks unclaimed on blanks", "value": round(blank_marks, 2), "unit": "marks",
         "formula": blank_formula},
    ]
    if not negative:
        short = sum(num(q.get("max_marks")) - num(q.get("estimated_marks"))
                    for q in questions if _kind(q) in ("wrong", "partial", "zero"))
        mcq = all(q.get("question_type") == "mcq" for q in questions)
        what = "wrong answers" if mcq else "partial credit"
        figures.append({"key": "short_marks", "label": f"Marks short on {what}", "value": round(short, 2),
                        "unit": "marks", "formula": f"Sum of (max - marks) over the {a} answered questions that "
                                                    f"missed full marks = {_m(short)}"})
        if bl:
            headline = f"Where marks went: {what} {_m(short)} marks short, blanks {_m(blank_marks)} marks"
        else:
            headline = f"Where marks went: {what}, {_m(short)} marks short of full credit"
        parts = [f"{n} {label}" for n, label in ((r, "full marks"), (st["partial"], "partial"),
                                                   (st["zero"], "zero"), (w, "wrong"), (bl, "blank")) if n]
        return {
            "id": "attempts", "tone": "warn" if short + blank_marks > 0 else "good",
            "headline": headline,
            "detail": (f"{a} of {st['scorable']} answered: {', '.join(parts) or 'nothing marked'}. "
                       f"Score {_m(s)}/{_m(t)} ({pct1(s, t)})."),
            "figures": figures,
            "evidence": {"kind": "questions", "filter": "blank" if blank_marks >= short else "wrong",
                         "refs": refs if blank_marks >= short else st["wrong_refs"], "anchor": "questions"},
        }
    acc = r / a if a else 0.0
    figures += [
        {"key": "penalty", "label": "Marks lost to wrong answers", "value": round(p, 2), "unit": "marks",
         "formula": f"{marking.plural(w, 'wrong answer')}, {_m(p)} marks deducted in all"},
        {"key": "score_without_wrong", "label": "Score without the wrong answers", "value": round(s + p, 2),
         "unit": "marks", "formula": f"{_m(s)} + {_m(p)} = {_m(s + p)} of {_m(t)} ({pct1(s + p, t)})"},
        {"key": "accuracy", "label": "Right when answered", "value": round(acc * 100, 1), "unit": "%",
         "formula": f"{r} right ÷ {a} answered = {pct1(r, a) if a else '0.0%'}"},
    ]
    # The realistic value of a blank: a guess between two options is worth 0.5 x right - 0.5 x wrong
    # marks, and answering pays above break-even = wrong / (right + wrong). Blank marks are only the
    # ceiling (as if every blank were right).
    guess = None
    if per_right and per_wrong and per_right > 0:
        be = per_wrong / (per_right + per_wrong) * 100.0
        two_way = 0.5 * per_right - 0.5 * per_wrong
        likely = bl / 2.0 * two_way if two_way > 0 else 0.0
        guess = {"be": be, "likely": likely, "two_way": two_way}
        figures[1] = {**figures[1], "label": "Most the blanks could add",
                      "formula": figures[1]["formula"] + " (only if every blank were right)"}
        figures.insert(1, {
            "key": "likely_gain", "label": "Half the blanks narrowed to two options", "value": float(round(likely)),
            "unit": "marks",
            "formula": f"{_g(bl / 2.0, 1)} × (0.5 × {_m(per_right)} {MINUS} 0.5 × {_m(per_wrong)}) = "
                       f"{_g(likely, 2)}, about {_m(round(likely))}"})
        figures.insert(2, {
            "key": "break_even", "label": "Break-even certainty", "value": round(be, 1), "unit": "%",
            "formula": f"{_m(per_wrong)} ÷ ({_m(per_right)} + {_m(per_wrong)}) = {_pct_rule(be)}: answer when "
                       "you are surer than this"})
    blank_part = f"{marking.plural(bl, 'question')} left blank — {_m(blank_marks)} marks unclaimed."
    acc_part = f"right on {pct1(r, a)} of what you answered ({r} of {a})" if a else "nothing answered"
    highlight = None
    if a == 0:
        headline, tone = "No questions answered", "warn"
        detail = f"All {st['scorable']} scorable questions were left blank — {_m(blank_marks)} marks unclaimed."
        evidence = {"kind": "questions", "filter": "blank", "refs": refs, "anchor": "questions"}
    elif p > 0 and acc < 0.35:
        headline, tone = f"Wrong answers are costing you {MINUS}{_m(p)} marks", "warn"
        detail = f"You were {acc_part}; wrong answers cost {_m(p)} marks ({_m(s + p)}/{_m(t)} without them)."
        if guess is not None:
            detail += (f" With +{_m(per_right)}/{MINUS}{_m(per_wrong)} marking, "
                       f"{_attempt_rule(guess['be'], 'only when')}.")
        highlight = f"{MINUS}{_m(p)}" if f"{MINUS}{_m(p)}" in detail else None
        evidence = {"kind": "questions", "filter": "wrong", "refs": st["wrong_refs"], "anchor": "questions"}
    elif st["scorable"] and bl / st["scorable"] >= 0.15 and acc >= 0.5:
        headline, tone = "Skipping, not wrong answers, is holding your score back", "warn"
        only = "only " if p < blank_marks else ""
        if guess is not None and guess["likely"] >= 1:
            detail = (f"{marking.plural(bl, 'question')} left blank. With +{_m(per_right)}/{MINUS}{_m(per_wrong)} marking, "
                      f"{_attempt_rule(guess['be'], 'whenever')}: narrowing half the blanks to two options is "
                      f"worth about +{_m(round(guess['likely']))} marks, {_m(blank_marks)} at most. You were "
                      f"{acc_part}; wrong answers cost {only}{_m(p)} marks.")
            highlight = f"+{_m(round(guess['likely']))}"
        else:
            detail = (f"{blank_part} Wrong answers cost {only}{_m(p)} marks ({_m(s + p)}/{_m(t)} without them), "
                      f"and you were {acc_part}.")
        evidence = {"kind": "questions", "filter": "blank", "refs": refs, "anchor": "questions"}
    else:
        headline, tone = "Your attempt strategy is working", "good"
        detail = (f"You were {acc_part}; wrong answers cost {_m(p)} marks and "
                  f"{marking.plural(bl, 'blank')} left {_m(blank_marks)} unclaimed.")
        evidence = {"kind": "questions", "filter": "wrong" if w else "blank",
                    "refs": st["wrong_refs"] if w else refs, "anchor": "questions"}
    return {"id": "attempts", "tone": tone, "headline": headline, "detail": detail, "figures": figures,
            "evidence": evidence, "highlight": highlight}


def _pct_rule(value: float) -> str:
    """A rule's cut point: '20%' when whole, else 1 decimal ('16.7%')."""
    return f"{value:.0f}%" if abs(value - round(value)) < 1e-9 else f"{value:.1f}%"


def _attempt_rule(break_even: float, when: str) -> str:
    """'answer whenever you can rule out one option (break-even is 20% sure)' when a 1-in-3 guess
    (4 options, one ruled out) beats break-even; else 'answer only when you are more than X% sure'."""
    if break_even < 100.0 / 3.0 - 1e-9:
        return (f"answer {when} you can rule out {'at least ' if when == 'only when' else ''}one option "
                f"(break-even is {_pct_rule(break_even)} sure)")
    return f"answer only when you are more than {_pct_rule(break_even)} sure"


def _area_text(row: dict[str, Any]) -> str:
    return f"{row['name']} {_m(row['score'])}/{_m(row['max_marks'])} ({pct1(row['score'], row['max_marks'])})"


def _subjects_insight(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None
) -> dict[str, Any] | None:
    level = "subject"
    rows = [r for r in _area_rows(questions, topics, rubric, "subject") if r["max_marks"] > 0]
    if len(rows) < 2:
        chapters = [r for r in _area_rows(questions, topics, rubric, "chapter") if r["max_marks"] > 0]
        if len(chapters) >= 2:
            rows, level = chapters, "chapter"
    if not rows:
        return None
    strongest = min(rows, key=lambda r: (-r["pct_exact"], -r["max_marks"], r["name"]))
    weakest = min(rows, key=lambda r: (r["pct_exact"], -(r["max_marks"] - r["score"]), r["name"]))
    mcq = all(q.get("question_type") == "mcq" for q in questions)
    w = weakest
    if mcq:
        answered = (f"you answered {w['attempted']} of {w['scorable']} and got {w['right']} right "
                    f"({pct1(w['right'], w['attempted'])})" if w["attempted"]
                    else f"you answered none of {w['scorable']}")
    else:
        parts = [f"{n} {label}" for n, label in ((w["right"], "full"), (w["partial"], "partial"),
                                                   (w["zero"], "zero"), (w["blank"], "blank")) if n]
        answered = f"{', '.join(parts)} of {marking.plural(w['n'], 'question')}"
    detail = f"{_area_text(w)}: {answered}."
    if strongest is not weakest:
        detail += f" Strongest: {_area_text(strongest)}."
    diagnosis = _diagnosis(w)
    if strongest is weakest:
        headline, tone = _fit_headline(f"{{name}}: {pct1(w['score'], w['max_marks'])} on this paper", w["name"]), (
            "good" if diagnosis == "solid" else "warn")
    elif diagnosis == "solid":
        headline, tone = _fit_headline(f"Every {level} is on track; {{name}} is the lowest", w["name"]), "good"
    else:
        lost = "wrong answers" if mcq else "incomplete answers"
        reason = {"skipping": ", mostly from skipping", "wrong_answers": f", mostly from {lost}",
                  "mixed": f": skipped and {lost}"}[diagnosis]
        headline, tone = _fit_headline(f"{{name}} is your weakest {level}{reason}", w["name"]), "warn"
    figures = [
        {"key": "weakest_pct", "label": f"{w['name']} score", "value": round(w["pct_exact"], 1), "unit": "%",
         "formula": f"{_m(w['score'])} ÷ {_m(w['max_marks'])} = {pct1(w['score'], w['max_marks'])}"},
        {"key": "weakest_answered", "label": f"{w['name']} answered", "value": float(w["attempted"]),
         "unit": "questions", "formula": f"{w['attempted']} answered of {w['scorable']} scorable "
                                         f"({w['right']} right, {w['wrong']} wrong, {w['blank']} blank)"},
    ]
    if strongest is not weakest:
        figures.append({"key": "strongest_pct", "label": f"{strongest['name']} score",
                        "value": round(strongest["pct_exact"], 1), "unit": "%",
                        "formula": f"{_m(strongest['score'])} ÷ {_m(strongest['max_marks'])} = "
                                   f"{pct1(strongest['score'], strongest['max_marks'])}"})
    evidence: dict[str, Any] = {
        "kind": "subject" if level == "subject" else "topic",
        "refs": w["wrong_refs"] + w["blank_refs"],
        "subject": w["subject"],
        "topic": None if level == "subject" else w["name"],
        "anchor": f"subject-{_slug(w['name'])}" if level == "subject" else w["anchor"],
    }
    return {"id": "subjects", "tone": tone, "headline": headline, "detail": detail, "figures": figures,
            "evidence": evidence}


def _focus_level(topics: list[dict[str, Any]]) -> str:
    return "chapter" if _chapter_level(topics) else "subject"


def _ranked_gains(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Largest gain first (tie: lower mastery, then name); rows with nothing to gain dropped."""
    return sorted((r for r in rows if r["gain"] > 1e-9), key=lambda r: (-r["gain"], r["pct_exact"], r["name"]))


def _join_names(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def _gain_figure(row: dict[str, Any], target: float) -> dict[str, Any]:
    return {"key": f"gain_{_slug(row['name'])}", "label": f"{row['name']} to {_g(target)}%",
            "value": round(row["gain"], 2), "unit": "marks",
            "formula": f"{_g(target / 100.0, 4)} × {_m(row['max_marks'])} {MINUS} {_m(row['score'])} = {_m(row['gain'])}"}


def _gain_insight(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None, *,
    total_score: float, total_marks: float, target: float = TARGET_MASTERY, target_name: str = "stretch",
) -> dict[str, Any] | None:
    """I3. Below the score card's target: the fewest subjects / chapters whose gains to that target
    reach it ("Path to On track"). At or above it: the biggest gain to the 85% stretch target."""
    level = _focus_level(topics)
    rows = [r for r in _area_rows(questions, topics, rubric, level, target) if r["max_marks"] > 0]
    if not rows:
        return None
    ranked = _ranked_gains(rows)
    noun = "chapter" if level == "chapter" else "subject"
    kind = "subject" if level == "subject" else "topic"

    def evidence(row: dict[str, Any]) -> dict[str, Any]:
        return {"kind": kind, "refs": row["wrong_refs"] + row["blank_refs"], "subject": row["subject"],
                "topic": None if level == "subject" else row["name"], "anchor": row["anchor"]}

    if not ranked:
        low = min(rows, key=lambda r: (r["pct_exact"], r["name"]))
        return {
            "id": "gain", "tone": "good",
            "headline": _fit_headline(
                f"Keep it up — lowest area {{name}} at {pct1(low['score'], low['max_marks'])}", low["name"]),
            "detail": (f"Every {noun} is at or above {_g(target)}%; keep {low['name']} warm with timed "
                       "mixed practice."),
            "figures": [{"key": "lowest_pct", "label": f"{low['name']} score", "value": round(low["pct_exact"], 1),
                         "unit": "%", "formula": f"{_m(low['score'])} ÷ {_m(low['max_marks'])} = "
                                                 f"{pct1(low['score'], low['max_marks'])}"}],
            "evidence": evidence(low), "highlight": None,
        }
    if target_name != "stretch":
        need = max(0.0, target / 100.0 * total_marks - total_score)
        picked, reached = _route(ranked, need)
        added = sum(r["gain"] for r in picked)
        projected = total_score + added
        line = _m(target / 100.0 * total_marks)
        if level == "subject" or len(picked) <= 2:
            headline = _fit_headline(f"Path to {target_name}: {{name}} to {_g(target)}%",
                                     _join_names([r["name"] for r in picked]))
        else:
            headline = f"Path to {target_name}: your top {len(picked)} chapters to {_g(target)}%"
        if len(picked) <= 2:
            steps = " and ".join(
                f"{r['name']} to {_g(target)}% ({_m(target / 100.0 * r['max_marks'])}/{_m(r['max_marks'])}) adds "
                f"+{_m(r['gain'])}" for r in picked)
        else:
            steps = ", ".join(f"{r['name']} +{_m(r['gain'])}" for r in picked)
        sums = f"{_m(total_score)} + {_m(added)} = {_m(projected)}/{_m(total_marks)} ({pct1(projected, total_marks)})"
        if reached:
            above = [r["name"] for r in sorted(rows, key=lambda r: (-r["pct_exact"], r["name"])) if r["gain"] <= 1e-9]
            above_text = (f" {_join_names(above)} {'is' if len(above) == 1 else 'are'} already at or above "
                          f"{_g(target)}%." if above and level == "subject" else "")
            detail = f"{steps}: {sums}, past the {target_name} line ({line}).{above_text}"
        else:
            detail = f"{steps}: {sums}; {_m(need - added)} more marks to {target_name} ({line})."
        figures = [_gain_figure(r, target) for r in picked] + [
            {"key": "projected", "label": f"Score with these at {_g(target)}%", "value": round(projected, 2),
             "unit": "marks", "formula": f"{_m(total_score)} + " + " + ".join(_m(r["gain"]) for r in picked)
                                         + f" = {_m(projected)} of {_m(total_marks)} ({pct1(projected, total_marks)})"},
            {"key": "target_line", "label": f"{target_name[0].upper()}{target_name[1:]} line",
             "value": round(target / 100.0 * total_marks, 2), "unit": "marks",
             "formula": f"{_g(target)}% of {_m(total_marks)} = {line}"},
        ]
        return {"id": "gain", "tone": "neutral", "headline": headline, "detail": detail, "figures": figures,
                "evidence": evidence(picked[0]), "highlight": f"{_m(projected)}/{_m(total_marks)}"}
    best = ranked[0]
    g = best["gain"]
    projected = total_score + g
    counted = ranked if level == "subject" else ranked[:MAX_FOCUS_ROWS]
    all_projected = total_score + sum(r["gain"] for r in counted)
    if level == "chapter":
        group = f"Top {marking.plural(len(counted), 'chapter')}"
    elif len(counted) == len(rows):
        group = NUMBER_WORDS.get(len(rows), f"All {len(rows)}") + " subjects"
    else:
        group = "Every subject"  # the ones already above the target stay where they are
    target_marks = target / 100.0 * best["max_marks"]
    detail = (f"Reaching {_g(target)}% in {best['name']} ({_m(target_marks)}/{_m(best['max_marks'])}) "
              f"takes you from {_m(total_score)} to {_m(projected)}/{_m(total_marks)} "
              f"({pct1(projected, total_marks)}).")
    if len(counted) > 1 or len(rows) > 1:
        detail += f" {group} at {_g(target)}%: {_m(all_projected)}/{_m(total_marks)} ({pct1(all_projected, total_marks)})."
    return {
        "id": "gain", "tone": "neutral",
        "headline": _fit_headline(f"Biggest gain: {{name}}, about +{_m(g)} marks", best["name"]),
        "detail": detail,
        "figures": [
            {**_gain_figure(best, target), "key": "gain", "label": f"Gain in {best['name']}"},
            {"key": "projected", "label": "Projected score", "value": round(projected, 2), "unit": "marks",
             "formula": f"{_m(total_score)} + {_m(g)} = {_m(projected)} of {_m(total_marks)} "
                        f"({pct1(projected, total_marks)})"},
            {"key": "all_projected", "label": f"{group} at {_g(target)}%", "value": round(all_projected, 2),
             "unit": "marks", "formula": f"{_m(total_score)} + " + " + ".join(_m(r["gain"]) for r in counted)
                                         + f" = {_m(all_projected)} ({pct1(all_projected, total_marks)})"},
        ],
        "evidence": evidence(best), "highlight": f"{_m(projected)}/{_m(total_marks)}",
    }


MAX_HEADLINE = 90


def _fit_headline(template: str, name: str) -> str:
    """template with '{name}' filled, the name shortened with an ellipsis so the line stays <= 90 chars."""
    room = MAX_HEADLINE - len(template.replace("{name}", ""))
    if len(name) > room:
        name = name[: max(4, room - 1)].rstrip() + "…"
    return template.replace("{name}", name)


def key_insights(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None = None, *,
    total_score: float, total_marks: float, negative: bool | None = None,
    target: float = TARGET_MASTERY, target_name: str = "stretch",
) -> list[dict[str, Any]]:
    """Exactly three deterministic KeyInsight dicts (no AI): attempts (I1), subjects (I2), gain (I3).
    Every number comes from the questions' marks with one formula and one format (1-decimal
    percentages from unrounded ratios); refs go into evidence arrays, never into the prose. `target`
    is the score card's target (focus_target), so I3 and the focus list aim at the same line."""
    if not questions or total_marks <= 0:
        return []
    negative = _negative_marking(questions, rubric) if negative is None else negative
    per_wrong = _wrong_penalty(questions, rubric) if negative else None
    out = [_attempts_insight(questions, negative=negative, per_right=_right_answer_marks(questions),
                             per_wrong=per_wrong),
           _subjects_insight(questions, topics, rubric),
           _gain_insight(questions, topics, rubric, total_score=total_score, total_marks=total_marks,
                         target=target, target_name=target_name)]
    return [i for i in out if i is not None]


def _refs_phrase(refs: list[int], what: str) -> str:
    """'the 19 you skipped (Q1, Q4, Q5, …)': the count, then the first 3 refs."""
    more = ", …" if len(refs) > 3 else ""
    return f"the {len(refs)} you {what} ({_qrefs(refs, 3)}{more})"


def _what_to_study(action: str, name: str, row: dict[str, Any]) -> str:
    """One sentence that names the same questions the chips show: the skipped ones first for a
    topic to learn, the wrong ones first otherwise (3 refs each at most)."""
    wrong, blank = row["wrong_refs"], row["blank_refs"]
    w_text = _refs_phrase(wrong, "got wrong") if wrong else ""
    b_text = _refs_phrase(blank, "skipped") if blank else ""
    if action == "learn":
        if blank and wrong:
            return f"Learn the {name} basics behind {b_text}, then redo {w_text}."
        if blank:
            return f"Learn the {name} basics behind {b_text}, then try them again."
        if wrong:
            return f"Rebuild {name} from the basics, then redo {w_text}."
        return f"Learn {name} from the basics, then do a short timed set."
    if action == "drill":
        if wrong:
            return (f"Fix {w_text}, then practise fresh {name} questions"
                    + (f"; try {b_text} after that." if blank else "."))
        return f"Practise fresh {name} questions under exam timing."
    if wrong:
        return f"Keep {name} warm: re-check {w_text}, then do a short mixed set."
    return f"Keep {name} warm with a short mixed set."


MAX_KEEP_WARM = 5


def focus_topics(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None = None,
    plan_rows: list[dict[str, Any]] | None = None, *, target: float = TARGET_MASTERY,
) -> dict[str, Any]:
    """FocusTopics: up to 5 chapters (or subjects, when the paper has no chapter breakdown) ranked by
    the marks they would add at `target`% on this paper (the score card's target, see focus_target) -
    the same formula as the gain key insight. The action follows each row's diagnosis (skipped ->
    learn, wrong answers -> drill, 70%+ -> review), as on the subject cards; areas already at the
    target are listed as keep_warm. plan_rows is accepted for older callers and not used."""
    del plan_rows
    level = _focus_level(topics)
    rows = [r for r in _area_rows(questions, topics, rubric, level, target) if r["max_marks"] > 0]
    out = []
    for r in _ranked_gains(rows)[:MAX_FOCUS_ROWS]:
        action = _diagnosis_action(r)
        refs = r["blank_refs"] + r["wrong_refs"] if action == "learn" else r["wrong_refs"] + r["blank_refs"]
        out.append({
            "topic": r["name"],
            "subject": r["subject"],
            "n": r["n"],
            "score": round(r["score"], 2),
            "max_marks": round(r["max_marks"], 2),
            "mastery": round(r["pct_exact"], 1),
            "right": r["right"],
            "wrong": r["wrong"] + r["partial"] + r["zero"],
            "blank": r["blank"],
            "marks_dropped": round(r["max_marks"] - r["score"], 2),
            "gain": round(r["gain"], 2),
            "action": action,
            "what_to_study": _what_to_study(action, r["name"], r),
            "question_refs": refs,
            "wrong_refs": r["wrong_refs"],
            "blank_refs": r["blank_refs"],
            "low_evidence": r["n"] < 3,
        })
    # Keep warm needs 2 or more questions: one question is a hint, not a measure.
    warm = sorted((r for r in rows if r["gain"] <= 1e-9 and r["n"] >= 2), key=lambda r: (r["pct_exact"], r["name"]))
    return {
        "level": level,
        "chapters_available": level == "chapter",
        "reason": "" if level == "chapter" else NO_CHAPTERS_REASON,
        "target_pct": round(target, 1),
        "rows": out,
        "keep_warm": [{"topic": r["name"], "subject": r["subject"], "mastery": round(r["pct_exact"], 1)}
                      for r in warm[:MAX_KEEP_WARM]],
        "keep_warm_more": max(0, len(warm) - MAX_KEEP_WARM),
    }


FOCUS_VERBS = {"learn": "learn", "drill": "fix the errors in", "review": "review"}


def student_summary(
    questions: list[dict[str, Any]], topics: list[dict[str, Any]], rubric: Rubric | None, *,
    total_score: float, total_marks: float, band: dict[str, Any] | None, focus: dict[str, Any],
) -> list[str]:
    """Plain lines for the student: score and band, strongest / weakest, the next step (aimed at
    the focus list's target). No OCR or coverage figures and no lists of question numbers (those
    live in evidence arrays)."""
    if total_marks <= 0:
        return []
    lines = []
    first = f"You scored {_m(total_score)}/{_m(total_marks)} ({pct1(total_score, total_marks)})"
    if band is not None:
        first += f" — {band['label']}."
        if band["marks_to_target"] > 0:
            first += (f" {_m(band['marks_to_target'])} marks to "
                      f"{'your target' if band['target_source'] == 'batch_target' else 'On track'} "
                      f"({_m(band['target_marks'])}/{_m(total_marks)}).")
    else:
        first += "."
    lines.append(first)
    subjects = [r for r in _area_rows(questions, topics, rubric, "subject") if r["max_marks"] > 0]
    if len(subjects) >= 2:
        strongest = min(subjects, key=lambda r: (-r["pct_exact"], -r["max_marks"], r["name"]))
        weakest = min(subjects, key=lambda r: (r["pct_exact"], -(r["max_marks"] - r["score"]), r["name"]))
        mcq = all(q.get("question_type") == "mcq" for q in questions)
        lost = "wrong answers" if mcq else "incomplete answers"
        why = {"skipping": ", mostly from skipping", "wrong_answers": f", mostly from {lost}",
               "mixed": f", from skipping and {lost}", "solid": ""}[_diagnosis(weakest)]
        lines.append(f"Strongest: {_area_text(strongest)}. Weakest: {_area_text(weakest)}{why}.")
    rows = focus.get("rows") or []
    target = num(focus.get("target_pct"), TARGET_MASTERY) or TARGET_MASTERY
    if rows:
        top = rows[0]
        need = num(band["marks_to_target"]) if band is not None else 0.0
        same_target = band is not None and abs(target - num(band["target_pct"])) < 1e-9
        picked, reached = _route(rows, need, limit=2) if need > 0 and same_target else ([], False)
        if reached and len(picked) == 2:
            second = picked[1]
            where = "your target" if band["target_source"] == "batch_target" else "On track"
            lines.append(f"Next step: {FOCUS_VERBS[top['action']]} {top['topic']} (+{_m(top['gain'])} marks at "
                         f"{_g(target)}%), then {FOCUS_VERBS[second['action']]} {second['topic']} "
                         f"(+{_m(second['gain'])}) — enough for {where}.")
        else:
            lines.append(f"Next step: {FOCUS_VERBS[top['action']]} {top['topic']} — reaching {_g(target)}% there "
                         f"is worth about +{_m(top['gain'])} marks.")
    return lines


def strengths_gaps_for(result: EvaluationResult, questions: list[dict[str, Any]]) -> dict[str, list[str]]:
    """The stored strengths / gaps with per-MCQ auto lines ('Q2 (Physics): Correct option A') replaced
    by topic-level lines ('Biology: right on 68 of 78 answered'); descriptive lines are kept."""
    stored = result.strengths_gaps if isinstance(result.strengths_gaps, dict) else {}
    mcq = {q.get("question") for q in questions if q.get("question_type") == "mcq"}
    out: dict[str, list[str]] = {}
    for key in ("strengths", "gaps"):
        kept = []
        for line in stored.get(key) or []:
            match = re.match(r"^Q(\d+) \(", str(line))
            if match and int(match.group(1)) in mcq:
                continue
            kept.append(str(line))
        if len(kept) < insights.MIN_INSIGHTS and mcq:
            for line in insights.mcq_topic_lines(questions, key):
                if len(kept) >= insights.MAX_INSIGHTS:
                    break
                if line.casefold() not in {k.casefold() for k in kept}:
                    kept.append(line)
        out[key] = kept[: insights.MAX_INSIGHTS] if mcq else kept
    return out


def _executive_summary(
    result: EvaluationResult, questions: list[dict[str, Any]], topics: list[dict[str, Any]],
    priorities: list[dict[str, Any]], pct: float,
) -> list[str]:
    counts = outcome_counts(questions)
    mean = _ocr_mean(questions)
    # A blank bonus MCQ is neither mapped nor blank (it scores full): name it so the counts add up.
    bonus_blank = [
        f"Q{q.get('question')}" for q in questions
        if marking.bonus_scored(q) and not str(q.get("student_answer") or "").strip()
    ]
    bonus = (
        f", plus {marking.plural(len(bonus_blank), 'bonus question')} left blank but scored "
        f"full ({', '.join(bonus_blank)})" if bonus_blank else ""
    )
    mcq_paper = bool(questions) and all(q.get("question_type") == "mcq" for q in questions)
    tally = (
        f"{counts['right']} right, {counts['wrong']} wrong" + (f", {counts['bonus']} bonus" if counts["bonus"] else "")
        if mcq_paper else f"{counts['full']} full, {counts['partial']} partial, {counts['zero']} zero marks"
    )
    coverage = (
        f"{counts['mapped']} of {counts['total_questions']} rubric questions transcribed and mapped; "
        + (f"mean OCR confidence {mean * 100:.1f}%; " if mean is not None else "mean OCR confidence not recorded; ")
        + f"{counts['blank']} blank{bonus} ({tally})."
    )
    strongest, weakest = _strongest_weakest(topics)
    result_line = (f"Draft result {_g(num(result.total_score))}/{_g(num(result.total_marks))} "
                   f"({pct1(num(result.total_score), num(result.total_marks))}).")
    if strongest is not None and weakest is not None and strongest is not weakest:
        result_line += (
            f" Strongest topic: {strongest.get('topic')} ({_frac(strongest)}); "
            f"weakest topic: {weakest.get('topic')} ({_frac(weakest)})."
        )
    elif len(topics) == 1:
        result_line += f" Only topic assessed: {strongest.get('topic')} ({_frac(strongest)})."
    elif weakest is not None:  # strongest is weakest: every topic ties on mastery
        result_line += (
            f" All {len(topics)} topics at {num(weakest.get('mastery')):.1f}%; most marks lost in "
            f"{weakest.get('topic')} ({_frac(weakest)})."
        )
    actions = []
    for index, p in enumerate(priorities[:2], start=1):
        intervention = p.get("intervention") or {}
        teach = str(intervention.get("teach") or f"Re-teach {p.get('topic')}").rstrip(".")
        actions.append(f"P{index} {p.get('topic')} - {teach}")
    if actions:
        action_line = f"Highest-value actions: {'; '.join(actions)}. {PROVISIONAL_NOTE}"
    else:
        action_line = f"No topic is below {_g(insights.MASTERED_THRESHOLD)}%: maintain with timed mixed practice. {PROVISIONAL_NOTE}"
    return [coverage, result_line, action_line]


def summary_line(result: EvaluationResult, rubric: Rubric | None = None) -> str:
    """Deterministic one-line summary (for student cards / PDFs when no AI summary was stored)."""
    urgency, _reasons, pct = result_urgency(result)
    questions = _question_items(result)
    topics = _topic_items(result, questions, rubric)
    priorities = [p for p in result.roi_recommendations or [] if isinstance(p, dict)]
    return _summary_line(result, topics, priorities, pct, urgency)


def _summary_line(result: EvaluationResult, topics: list[dict[str, Any]], priorities: list[dict[str, Any]], pct: float, urgency: str) -> str:
    strongest, weakest = _strongest_weakest(topics)
    line = (f"Scored {_g(num(result.total_score))}/{_g(num(result.total_marks))} "
            f"({pct1(num(result.total_score), num(result.total_marks))}, {URGENCY_LABELS[urgency]})")
    if strongest is not None and weakest is not None and strongest is not weakest:
        line += f"; strongest {strongest.get('topic')} ({_frac(strongest)}), weakest {weakest.get('topic')} ({_frac(weakest)})"
    if priorities:
        line += f"; top priority {priorities[0].get('topic')}"
    return line + "."


def _qualitative_ranks(priorities: list[dict[str, Any]], topics: list[dict[str, Any]]) -> dict[str, int]:
    by_topic = {str(t.get("topic")): t for t in topics}

    def key(p: dict[str, Any]) -> tuple:
        t = by_topic.get(str(p.get("topic")), {})
        lost = num(t.get("max_marks")) - num(t.get("score"))
        return (-lost, -int(num(t.get("blank"))), -int(num(t.get("n"))), str(p.get("topic")))

    return {str(p.get("topic")): rank for rank, p in enumerate(sorted(priorities, key=key), start=1)}


def _priority_items(
    result: EvaluationResult,
    questions: list[dict[str, Any]],
    topics: list[dict[str, Any]],
    rubric: Rubric | None,
    plan: dict[str, Any] | None = None,
    rows: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    stored = [dict(p) for p in result.roi_recommendations or [] if isinstance(p, dict)]
    criteria = _criteria_by_question(rubric)
    qualitative = _qualitative_ranks(stored, topics)
    by_topic = {r["topic"]: r for r in rows or []}
    days = plan.get("days_to_exam") if plan else None
    mode = plan.get("strategy_mode") if plan else None
    items = []
    for item in stored:
        topic = str(item.get("topic") or "")
        row = by_topic.get(topic)
        if not isinstance(item.get("trigger_questions"), list):
            item["trigger_questions"] = insights.trigger_questions(topic, questions)
        stored_intervention = item.get("intervention")
        if not isinstance(stored_intervention, dict) or stored_intervention.get("source") == "template":
            # Templates are deterministic, so they are rebuilt at read time with the current rules.
            item["intervention"] = insights.topic_intervention(topic, questions, criteria)
        item["projected_gain_marks"] = row["gain_marks"] if row else None
        item["target_mastery"] = row["target_mastery"] if row else None
        item["gain_low"] = row["gain_low"] if row else None
        item["gain_high"] = row["gain_high"] if row else None
        item["qualitative_rank"] = qualitative.get(topic)
        item["calibrated"] = False
        rationale = str(item.get("rationale") or "")
        if row is not None:
            rationale = re.split(r"\s*(?:(?:Illustrative|Measured) matrix|Subject mark share):", rationale, maxsplit=1)[0]
            exam = plan.get("exam") if plan else "NEET"
            matrix = load_matrix(exam) or {}
            mapped = row.get("_mapped", False)
            label = _matrix_label(exam) if mapped else "Subject mark share"
            source = (f"Weightage {matrix.get('version', 'none')}; source: {matrix.get('source', 'subject mark share')}."
                      if mapped else "Source: NEET subject weights x rubric marks share.")
            placement = f"study-plan rank #{row['rank']}" if row.get("rank") else "outside this week's study-plan top 5"
            item["rationale"] = (
                f"{rationale} {label}: {_g(row['exam_marks'])} of {_g(EXAM_TOTAL_MARKS)} exam marks; "
                f"{_days_text(days)} ({mode} mode): {placement}. "
                f"{source}"
            ).strip()
        items.append(item)
    return items


def result_extras(
    db: Session,
    *,
    sub: StudentSubmission,
    result: EvaluationResult,
    rubric: Rubric,
    batch: Batch,
    institution: Institution,
    median_memo: BatchMedianMemo | None = None,
) -> dict[str, Any]:
    """Keys: urgency, urgency_reasons, percentage, summary, executive_summary, student_summary,
    key_insights, score_band, focus_topics, strengths_gaps, teaching_nudges, confusions,
    outcome_counts, subject_rollup, scoring_controls, roi_basis, study_plan, topic_mastery,
    roi_recommendations, question_evaluations (the last three replace the stored lists in
    result_view.build_result; strengths_gaps replaces the stored one with per-MCQ lines cleaned up)."""
    urgency, reasons, pct = result_urgency(result)
    # Legacy and seeded rows gain the v3 question keys (and result_kind) at read time, never re-scored.
    questions = marking.annotate_questions(_question_items(result), rubric.content if rubric is not None else None)
    topics = _topic_items(result, questions, rubric)
    plan, rows = _study_plan_with_rows(result=result, rubric=rubric, batch=batch, questions=questions, topics=topics)
    priorities = _priority_items(result, questions, topics, rubric, plan, rows)
    item_sum = round(sum(float(q.get("estimated_marks") or 0) for q in questions), 4)
    matrix = load_matrix(plan["exam"]) or {}
    stored_summary = " ".join(str(result.summary or "").split())
    total_score, total_marks = num(result.total_score), num(result.total_marks)
    band = _guarded("score_band", lambda: score_band(
        questions, urgency=urgency, total_score=total_score, total_marks=total_marks, batch=batch,
        batch_median=_guarded("batch_median", lambda: batch_median_marks(db, sub, memo=median_memo), None)), None)
    # One target for the student: the score card's (On track line or batch target), else 85%.
    target, target_name = focus_target(band)
    # An incomplete attempt (under half answered): unanswered questions were most likely never reached,
    # so priorities rest on the answered ones only, never on untouched blanks.
    partial = attempt_scope.is_partial_counts(outcome_counts(questions))
    focus_questions = [q for q in questions if q.get("result_kind") != "blank"] if partial else questions
    focus = _guarded("focus_topics", lambda: focus_topics(focus_questions, topics, rubric, target=target),
                     {"level": "subject", "chapters_available": False, "reason": NO_CHAPTERS_REASON, "rows": [],
                      "target_pct": target, "keep_warm": [], "keep_warm_more": 0})
    effort_kind = _effort_source_kind(rows)
    return {
        "urgency": urgency,
        "urgency_reasons": reasons,
        "percentage": pct,
        # The AI summary when one was stored; null otherwise (the contract test pins null for rows
        # without one) - executive_summary always carries the deterministic narrative.
        "summary": stored_summary or None,
        # Faculty narrative (coverage, OCR, question lists); student_summary is the student's version.
        "executive_summary": _executive_summary(result, questions, topics, priorities, pct),
        "student_summary": _guarded("student_summary", lambda: student_summary(
            questions, topics, rubric, total_score=total_score, total_marks=total_marks, band=band, focus=focus), []),
        "key_insights": _guarded("key_insights", lambda: key_insights(
            questions, topics, rubric, total_score=total_score, total_marks=total_marks, target=target,
            target_name=target_name), []),
        "score_band": band,
        "focus_topics": focus,
        "strengths_gaps": _guarded("strengths_gaps", lambda: strengths_gaps_for(result, questions),
                                   result.strengths_gaps or {"strengths": [], "gaps": []}),
        "teaching_nudges": _nudges(result, priorities, questions),
        "confusions": _confusion_items(result),
        "outcome_counts": outcome_counts(questions),
        "subject_rollup": _subject_rollup(topics, questions, rubric),
        "scoring_controls": {
            "key_source": "saved_test" if getattr(rubric, "source", None) == "saved_test" else "drafted",
            # DEFAULT_MARKING_RULE (== MARKING_RULE) unless the rubric has MCQs or a marking policy.
            "marking_rule": marking.marking_rule_text(rubric.content if rubric is not None else None),
            "rubric_version": rubric.version,
            "rubric_status": rubric.status if rubric.status in ("AUTHOR_DRAFT", "FACULTY_APPROVED") else "AUTHOR_DRAFT",
            "rubric_hash": result.rubric_hash or rubric.rubric_hash or "",
            "item_sum": item_sum,
            "reported_total": float(result.total_score),
            "parity": abs(item_sum - float(result.total_score)) < 1e-6,
            "llm_total_used": False,
        },
        "roi_basis": {
            "calculation_version": CALCULATION_VERSION,
            "matrix_version": str(matrix.get("version") or "none"),
            "weightage_source": str(matrix.get("source") or "NEET subject weights x rubric marks share"),
            "effort_source": "Matrix effort bands by mastery (from_low <40%, from_mid 40-70%, from_high 70%+); "
                              "rubric effort_hours where matrix bands are absent or zero"
                             + ("; the focus topics carry placeholder effort (a whole subject or the 1 h rubric "
                                "default), so ROI per hour is not meaningful" if effort_kind == "placeholder" else ""),
            "forecast_status": "UNAVAILABLE",
            "reason": FORECAST_REASON,
            "calibrated": False,
            "effort_source_kind": effort_kind,
        },
        "study_plan": plan,
        "topic_mastery": topics,
        "roi_recommendations": priorities,
        "question_evaluations": questions,
    }


def _effort_source_kind(rows: list[dict[str, Any]]) -> str:
    """'placeholder' when a focus topic's effort is not an estimate; 'matrix' when every topic's effort
    comes from the weightage matrix; 'rubric' otherwise."""
    focus = [r for r in rows if r.get("rank")] or rows
    if any(r.get("_effort_source") == "placeholder" for r in focus):
        return "placeholder"
    if rows and all(r.get("_effort_source") == "matrix" for r in rows):
        return "matrix"
    return "rubric" if rows else "matrix"


def _guarded(name: str, build, default):
    """A new report block must never break the report: log the bug and use the default."""
    try:
        return build()
    except Exception:  # noqa: BLE001
        logger.exception("analytics.%s failed - using its default", name)
        return default


def _nudges(result: EvaluationResult, priorities: list[dict[str, Any]], questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # Template nudges are deterministic, so they are rebuilt with the current rules (wrong answers
    # cited before blanks, never a single blank as the only evidence); AI / faculty nudges are kept.
    stored = [n for n in _nudge_items(result) if n.get("source") != "template"]
    if len(stored) >= insights.MIN_NUDGES:
        return stored[: insights.MAX_NUDGES]
    return insights.top_up_nudges(stored, priorities, questions)


def card_strengths_gaps(result: EvaluationResult, rubric: Rubric | None) -> dict[str, list[str]]:
    """strengths_gaps_for a student card (the same read-time clean-up as the report)."""
    fallback = result.strengths_gaps if isinstance(result.strengths_gaps, dict) else {"strengths": [], "gaps": []}
    return _guarded("card_strengths_gaps", lambda: strengths_gaps_for(
        result, marking.annotate_questions(_question_items(result), rubric.content if rubric is not None else None)
    ), fallback)


def nudges_for(result: EvaluationResult) -> list[dict[str, Any]]:
    """TeachingNudge dicts for a student card: the stored nudges, else deterministic templates."""
    questions = _question_items(result)
    priorities = [p for p in result.roi_recommendations or [] if isinstance(p, dict)]
    return _nudges(result, priorities, questions)


def focus_items(
    *, result: EvaluationResult, rubric: Rubric, batch: Batch, limit: int = 3
) -> list[dict[str, Any]]:
    """FocusItem dicts: the top study-plan focus topics (engine v2) with their quadrant."""
    plan = build_study_plan(result=result, rubric=rubric, batch=batch)
    return [
        {
            "topic": row["topic"],
            "roi": row["roi"],
            "rank": int(row["rank"] or index),
            "projected_gain_marks": row["gain_marks"],
            "quadrant": row["quadrant"],
        }
        for index, row in enumerate(plan["focus"][: max(0, limit)], start=1)
    ]


# --------------------------------------------------------------------------- #
# Cohort extras
# --------------------------------------------------------------------------- #
def norm(text: Any) -> str:
    """Whitespace-collapsed, case-folded text: how names, topics and subjects are compared."""
    return " ".join(str(text or "").split()).casefold()


def _common_errors(pairs: list[tuple[StudentSubmission, EvaluationResult]]) -> list[dict[str, Any]]:
    """Grader gaps shared by 2+ students, grouped by (question, topic, case/whitespace-normalised
    text) - the topic keeps Q3 of two different tests apart in a mixed-rubric cohort."""
    groups: dict[tuple[int, str, str], dict[str, Any]] = {}
    for sub, result in pairs:
        for q in result.question_evaluations or []:
            if not isinstance(q, dict) or not isinstance(q.get("question"), int):
                continue
            for gap in q.get("gaps") or []:
                text = " ".join(str(gap or "").split())
                if not text:
                    continue
                group = groups.setdefault(
                    (q["question"], norm(q.get("topic")), norm(text)),
                    {"question": q["question"], "topic": str(q.get("topic") or ""), "error": text, "students": []},
                )
                if sub.student_name not in group["students"]:
                    group["students"].append(sub.student_name)
    denominator = len(pairs)
    rows = [
        {**g, "count": len(g["students"]), "denominator": denominator}
        for g in groups.values() if len(g["students"]) >= 2
    ]
    rows.sort(key=lambda r: (-r["count"], r["question"], r["error"].casefold()))
    return [
        {"question": r["question"], "topic": r["topic"], "error": r["error"], "count": r["count"],
         "denominator": r["denominator"], "students": r["students"]}
        for r in rows[:8]
    ]


def _confusion_clusters(pairs: list[tuple[StudentSubmission, EvaluationResult]]) -> list[dict[str, Any]]:
    clusters: dict[tuple[str, str], dict[str, Any]] = {}
    for sub, result in pairs:
        for c in _confusion_items(result):
            key = tuple(sorted((norm(c["concept_a"]), norm(c["concept_b"]))))
            cluster = clusters.setdefault(
                key, {"concept_a": str(c["concept_a"]).strip(), "concept_b": str(c["concept_b"]).strip(), "students": []}
            )
            if sub.student_name not in cluster["students"]:
                cluster["students"].append(sub.student_name)
    out = [{**c, "count": len(c["students"])} for c in clusters.values()]
    out.sort(key=lambda c: (-c["count"], c["concept_a"].casefold(), c["concept_b"].casefold()))
    return [{"concept_a": c["concept_a"], "concept_b": c["concept_b"], "count": c["count"], "students": c["students"]}
            for c in out]


def _class_interventions(
    pairs: list[tuple[StudentSubmission, EvaluationResult]],
    common_errors: list[dict[str, Any]],
    clusters: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    denominator = len(pairs)
    per_topic: dict[str, list[float]] = {}
    weak: dict[str, list[str]] = {}
    for sub, result in pairs:
        for t in result.topic_mastery or []:
            if not isinstance(t, dict) or not t.get("topic"):
                continue
            mastery = num(t.get("mastery"))
            per_topic.setdefault(str(t["topic"]), []).append(mastery)
            if mastery < TOPIC_GAP_MASTERY:
                weak.setdefault(str(t["topic"]), []).append(sub.student_name)
    ranked = sorted(
        (topic for topic in weak if weak[topic]),
        key=lambda topic: (-len(weak[topic]), fmean(per_topic[topic]), topic),
    )
    out = []
    for topic in ranked[:3]:
        count = len(weak[topic])
        error = next((e for e in common_errors if e["topic"] == topic), None)
        rationale = (
            f"{count} of {denominator} students below {_g(TOPIC_GAP_MASTERY)}% in {topic} "
            f"(class mean {fmean(per_topic[topic]):.1f}%)."
        )
        if error:
            rationale += f" Most common error: \"{error['error']}\" ({error['count']}/{error['denominator']}, Q{error['question']})."
        out.append({
            "topic": topic,
            "action": f"10-min re-teach + 5 unseen questions for {marking.plural(count, 'student')}",
            "students_count": count,
            "rationale": rationale,
        })
    for cluster in clusters:
        if len(out) >= 4 or cluster["count"] < 2:
            break
        out.append({
            "topic": f"{cluster['concept_a']} vs {cluster['concept_b']}",
            "action": (
                f"Side-by-side contrast table + 3 discriminating questions for {cluster['count']} students"
            ),
            "students_count": cluster["count"],
            "rationale": (
                f"{cluster['count']} of {denominator} students merged or swapped {cluster['concept_a']} and "
                f"{cluster['concept_b']} in their answers."
            ),
        })
    return out


def cohort_extras(
    *,
    pairs: list[tuple[StudentSubmission, EvaluationResult]],
    rubrics: dict[int, Rubric],
    batch: Batch | None,
) -> dict[str, Any]:
    """Keys: urgency_counts, ranking, at_risk, common_errors, interventions, confusion_clusters.
    Every list uses the analysed (completed) students as its denominator."""
    counts = {level: 0 for level in URGENCY_LEVELS}
    rows = []
    at_risk = []
    for sub, result in pairs:
        urgency, reasons, pct = result_urgency(result)
        counts[urgency] += 1
        rows.append(
            {
                "submission_id": sub.id,
                "student_name": sub.student_name,
                "student_ref": student_key(sub),
                "score": float(result.total_score),
                "total_marks": float(result.total_marks),
                "pct": pct,
                "urgency": urgency,
            }
        )
        if urgency == "at_risk":
            top = next((p for p in result.roi_recommendations or [] if isinstance(p, dict)), None)
            at_risk.append(
                {
                    "submission_id": sub.id,
                    "student_name": sub.student_name,
                    "pct": pct,
                    "reasons": reasons,
                    "top_gap": str(top.get("topic")) if top else None,
                }
            )
    rows.sort(key=lambda r: (-r["pct"], r["student_name"].casefold(), r["submission_id"]))
    ranking = [{"rank": index, **row} for index, row in enumerate(rows, start=1)]
    at_risk.sort(key=lambda r: (r["pct"], r["student_name"].casefold()))
    common_errors = _common_errors(pairs)
    clusters = _confusion_clusters(pairs)
    return {
        "urgency_counts": counts,
        "ranking": ranking,
        "at_risk": at_risk,
        "common_errors": common_errors,
        "interventions": _class_interventions(pairs, common_errors, clusters),
        "confusion_clusters": clusters,
    }
