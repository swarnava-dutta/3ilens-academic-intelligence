"""Question-bank tagging: Claude reads each past-paper question from its rendered image and
returns the verbatim stem and options (maths in LaTeX) with subject, NEET syllabus chapter,
topic, question format, difficulty and a short worked solution checked against the printed
answer. TAG_BATCH questions per call, several calls at a time.
No database access; model usage records go to on_usage."""
from __future__ import annotations

import base64
import difflib
import logging
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

import ai
import analytics
import insights
import marking
from ai_schemas import ModelUsage
from config import get_settings

logger = logging.getLogger(__name__)

TAG_BATCH = 8  # ponytail: fixed batch size, a truncated reply is split in half; tune from measured cost per question
TAG_EFFORT = "medium"  # pilot: low misread a circuit figure (31/32 right), medium 32/32 for about 1% more
USAGE_PURPOSE = "question_tag"
SUBJECTS = ("Physics", "Chemistry", "Biology")
FORMATS = ("single_correct", "assertion_reason", "statements", "match_list")
DIFFICULTIES = ("easy", "medium", "hard")
# A wrong or unusable key, or a model the key cannot use, fails every batch the same way.
_CONFIG_CODES = frozenset({"auth", "permission", "model_not_found"})


@dataclass
class TagInput:
    number: int
    subject_hint: str | None
    text: str
    options: list[str]
    image: bytes
    has_figure: bool
    out_of_syllabus: bool = False  # printed in the paper's "Out of syllabus" section
    key: list[str] = field(default_factory=list)  # printed answer letters, [] when the paper has none


@dataclass
class Tagged:
    number: int
    subject: str
    chapter: str
    topic: str
    question_text: str
    options: list[str]
    question_format: str
    difficulty: str
    solution: str = ""  # key steps, ending "Answer: (B)"
    solution_note: str = ""  # why the printed answer or the question looks wrong; empty normally
    model: str = ""  # the model that tagged it (ModelUsage.model_served, else model_requested)


# Strict schema for the request (every field required); the reply is parsed leniently.
class _TaggedQuestionWire(BaseModel):
    model_config = ConfigDict(title="TaggedQuestion")

    number: int = Field(description="The question number from its label.")
    subject: Literal["Physics", "Chemistry", "Biology"]
    chapter: str = Field(description="One exact chapter name from the chapter lists.")
    topic: str = Field(description="The concept tested, in 2-6 words.")
    question_text: str = Field(description="The stem exactly as printed; maths in LaTeX between $...$.")
    options: list[str] = Field(description="The option texts in printed order, without their labels.")
    question_format: Literal["single_correct", "assertion_reason", "statements", "match_list"]
    difficulty: Literal["easy", "medium", "hard"]
    solution: str = Field(description='The key steps, maths in LaTeX between $...$, ending with "Answer: (B)".')
    solution_note: str = Field(description="Empty, or one line on why the printed answer or the question looks wrong.")


class QuestionTagsWire(BaseModel):
    model_config = ConfigDict(title="QuestionTags")

    questions: list[_TaggedQuestionWire]


class _TaggedQuestionParse(BaseModel):
    number: Any = None
    subject: Any = ""
    chapter: Any = ""
    topic: Any = ""
    question_text: Any = ""
    options: list[Any] = Field(default_factory=list)
    question_format: Any = ""
    difficulty: Any = ""
    solution: Any = ""
    solution_note: Any = ""


class _QuestionTagsParse(BaseModel):
    questions: list[_TaggedQuestionParse] = Field(default_factory=list)


SYSTEM_PROMPT = """\
You catalogue NEET and AIPMT past-paper multiple-choice questions for a question bank. Each \
question arrives as its text layer followed by an image of the printed question. The text layer \
often drops mathematics, symbols and options drawn as graphics, so the image is the source.

For every question return:
- number: the question number from its label.
- question_text: the stem exactly as printed, transcribed from the IMAGE; use the text layer \
only to confirm wording. Write all mathematics in LaTeX between $...$: every symbol and variable, \
even a single letter in running text ($m$, $\\theta$), expressions ($a = g\\tan\\theta$), \
quantities with units ($20\\ \\mathrm{cm}$) and chemical formulae ($\\mathrm{CO}$, \
$\\mathrm{H_2SO_4}$). Never describe, name or transcribe a figure, graph, diagram, circuit, drawn \
structure or reaction scheme: figures are kept as images. Keep "Statement I" / "Statement II", \
"Assertion (A)" / "Reason (R)" and matching lists (List-I / List-II, Column I / Column II) as \
printed, one item per line.
- options: the option texts in printed order, transcribed the same way, without the (A)/(1) \
labels. An option that is only a figure, graph or drawn structure is "" (keep any words printed \
beside it). Write a matching option as "A → (iii), B → (i), ..." with the printed labels, also \
when it is printed as a small table.
- subject: Physics, Chemistry or Biology, judged from the content (Biology covers Botany and \
Zoology); the section name is only a hint.
- chapter: for a question in a syllabus section, exactly one chapter name from the syllabus list \
below for that subject. For a question marked "out of syllabus", the NCERT chapter that teaches \
the concept, named exactly as in either list below; when that chapter is no longer in the \
syllabus, never substitute the nearest syllabus chapter.
- topic: the specific concept tested, in 2-6 words.
- question_format: assertion_reason, statements (the stem lists several statements or items and \
asks which of them, or how many, are correct), match_list (match List-I with List-II), or \
single_correct for any other question, including one whose four options are statements.
- difficulty: for a NEET aspirant, easy (direct recall or one step), medium (a standard problem \
of two or three steps, or an applied concept) or hard (several non-routine steps or a common trap).
- solution: a concise worked solution in your own words, never quoted from any publisher: the key \
steps in at most about 120 words, mathematics in LaTeX between $...$, ending with "Answer: (B)", \
or "Answer: (A), (C)" when several options are correct. Letter the options (A), (B), (C), (D) in \
printed order, whatever labels the paper uses. For a question with a figure, refer to the figure \
instead of describing it at length. Solve the question yourself first, then compare your answer \
with the printed one. When no answer is printed, give the answer you reach. When your working \
cannot reach the printed answer, still write the best solution you can and end with the answer you \
reach; never bend the physics, chemistry or biology, or state a fact you know to be false, to fit \
the printed answer. Write only the finished working: no drafts, second thoughts or corrections.
- solution_note: empty normally. One line when there is no printed answer ("no printed answer"), \
when you believe the printed answer is wrong, or when the question is ambiguous or defective, \
giving the reason.

NEET syllabus chapters (separated by " | "):
"""

# NCERT chapters (pre-2023 editions) missing from the NEET syllabus list: where past papers'
# out-of-syllabus questions come from.
# ponytail: fixed list, update it when the syllabus matrix in analytics changes.
NCERT_DROPPED = {
    "Physics": ["Physical World", "Communication Systems"],
    "Chemistry": [
        "States of Matter", "Hydrogen", "The s-Block Elements", "Environmental Chemistry", "The Solid State",
        "Surface Chemistry", "General Principles and Processes of Isolation of Elements", "Polymers",
        "Chemistry in Everyday Life",
    ],
    "Biology": [
        "Transport in Plants", "Mineral Nutrition", "Digestion and Absorption", "Reproduction in Organisms",
        "Strategies for Enhancement in Food Production", "Environmental Issues",
    ],
}


def _syllabus() -> dict[str, list[str]]:
    matrix = analytics.load_matrix("NEET") or {}
    return {subject: list(names) for subject, names in (matrix.get("syllabus") or {}).items()}


def _system_prompt(syllabus: dict[str, list[str]]) -> str:
    def lines(chapters: dict[str, list[str]]) -> str:
        return "\n".join(f"{subject}: {' | '.join(names)}" for subject, names in chapters.items())

    return f"{SYSTEM_PROMPT}{lines(syllabus)}\n\nNCERT chapters no longer in the syllabus:\n{lines(NCERT_DROPPED)}"


def _canonical_chapter(syllabus: dict[str, list[str]], subject: str, chapter: str) -> str:
    """The listed spelling of `chapter` for `subject`, from the syllabus or NCERT_DROPPED
    (case-insensitive exact match, else a close match at 0.85); anything else is kept as given."""
    given = " ".join(str(chapter or "").split())
    by_key = {name.casefold(): name for name in [*syllabus.get(subject, []), *NCERT_DROPPED.get(subject, [])]}
    close = difflib.get_close_matches(given.casefold(), list(by_key), n=1, cutoff=0.85)
    return by_key.get(given.casefold()) or (by_key[close[0]] if close else given)


def _content(batch: list[TagInput]) -> list[dict[str, Any]]:
    content: list[dict[str, Any]] = []
    for item in batch:
        options = " ".join(f"({chr(65 + i)}) {' '.join(str(o).split())}".rstrip() for i, o in enumerate(item.options))
        section = ((item.subject_hint or "unknown") + (", out of syllabus" if item.out_of_syllabus else "")
                   + (", has a figure" if item.has_figure else ""))
        content.append({"type": "text", "text": (
            f"Question {item.number} (section: {section}). Text layer (maths may be missing): "
            f"{' '.join(item.text.split())} | Options: {options} | "
            f"Printed answer: {', '.join(item.key) or 'none printed'}"
        )})
        content.append({"type": "image", "source": {
            "type": "base64", "media_type": "image/png", "data": base64.standard_b64encode(item.image).decode("ascii"),
        }})
    content.append({"type": "text", "text": (
        f"Catalogue each of these {len(batch)} questions ({marking._ranges([i.number for i in batch])}) "
        "and return one entry per question."
    )})
    return content


def _tags(
    batch: list[TagInput], entries: list[_TaggedQuestionParse], syllabus: dict[str, list[str]], model: str
) -> dict[int, Tagged]:
    """Usable reply entries for numbers in this batch (first entry per number wins)."""
    wanted = {item.number for item in batch}
    out: dict[int, Tagged] = {}
    for entry in entries:
        number = insights._as_int(entry.number)
        subject = str(entry.subject or "").strip().capitalize()
        question_format = str(entry.question_format or "").strip().lower()
        difficulty = str(entry.difficulty or "").strip().lower()
        text = str(entry.question_text or "").strip()
        if (number not in wanted or number in out or subject not in SUBJECTS or question_format not in FORMATS
                or difficulty not in DIFFICULTIES or not text or len(entry.options) != 4):
            continue
        out[number] = Tagged(
            number=number, subject=subject, chapter=_canonical_chapter(syllabus, subject, entry.chapter),
            topic=" ".join(str(entry.topic or "").split()), question_text=text,
            options=[str(o).strip() for o in entry.options], question_format=question_format, difficulty=difficulty,
            solution=str(entry.solution or "").strip(), solution_note=" ".join(str(entry.solution_note or "").split()),
            model=model,
        )
    return out


def tag_questions(
    items: list[TagInput], *, on_usage: ai.UsageCallback | None = None
) -> tuple[dict[int, Tagged], list[str]]:
    """(tags by question number, warnings). A batch is retried once after a transient error and
    split in half when its reply is truncated; a batch that still fails, or numbers a reply
    leaves out, are named in a warning and the other batches are kept. A missing or rejected
    API key raises."""
    settings = get_settings()
    ai._require_anthropic_key(settings)
    if not items:
        return {}, []
    syllabus = _syllabus()
    system = _system_prompt(syllabus)

    def call(batch: list[TagInput], record_usage: ai.UsageCallback) -> tuple[list[_TaggedQuestionParse], str]:
        """The reply's entries and the model that wrote them."""
        usages: list[ModelUsage] = []

        def record(usage: ModelUsage) -> None:
            usages.append(usage)
            record_usage(usage)

        request = ai._claude_request(settings, system, _content(batch), QuestionTagsWire, TAG_EFFORT)
        parsed, _response, _text = ai._claude_structured(
            settings, request, step=USAGE_PURPOSE, usage_purpose=USAGE_PURPOSE, on_usage=record,
            image_count=len(batch), parse_model=_QuestionTagsParse,
        )
        return parsed.questions, usages[-1].model_served or usages[-1].model_requested

    def read(batch: list[TagInput], record_usage: ai.UsageCallback) -> tuple[dict[int, Tagged], list[str]]:
        tags: dict[int, Tagged] = {}
        warnings: list[str] = []

        def run(part: list[TagInput]) -> None:
            numbers = marking._ranges([item.number for item in part])
            try:
                try:
                    entries, model = call(part, record_usage)
                except ai.AIServiceError as exc:
                    if not exc.transient:
                        raise
                    logger.warning("Question tags %s: %s - retrying once", numbers, exc.code)
                    entries, model = call(part, record_usage)
            except ai.AIServiceError as exc:
                if exc.code in _CONFIG_CODES:
                    raise
                if exc.code == "truncated" and len(part) > 1:
                    half = len(part) // 2
                    run(part[:half])
                    run(part[half:])
                else:
                    warnings.append(f"Tagging failed for {numbers} ({ai._SHORT_REASONS.get(exc.code, exc.code)}).")
                return
            found = _tags(part, entries, syllabus, model)
            tags.update(found)
            missed = [item.number for item in part if item.number not in found]
            if missed:
                warnings.append(f"Tagging returned nothing usable for {marking._ranges(missed)}.")

        run(batch)
        return tags, warnings

    results = ai._run_chunks(
        ai.chunk_pages(items, TAG_BATCH), read, concurrency=settings.ai_chunk_concurrency,
        on_usage=on_usage, stop_on_error=True,
    )
    tags: dict[int, Tagged] = {}
    warnings: list[str] = []
    for result, error in results:
        if error is not None:
            raise error  # configuration problems and unexpected errors are not per-batch failures
        if result is not None:
            tags.update(result[0])
            warnings.extend(result[1])
    logger.info("Question tags: %d of %d question(s) tagged, %d warning(s)", len(tags), len(items), len(warnings))
    return tags, warnings
