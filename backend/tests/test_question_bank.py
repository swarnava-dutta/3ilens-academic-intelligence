"""question_bank: ingest with parse / render / tag faked (no AI, no real PDF), the free duplicate
checks, replace, cross-paper duplicates, qids and sections, solutions and provenance, mock-test
patterns and filters, the CLI (including concurrent ingest) and the solution columns' migration."""
from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
import threading
import time
from collections import Counter
from contextlib import closing
from pathlib import Path

import pytest
from sqlalchemy import event, select

import analytics
import database
import hashing
import qbank_parse
import qbank_tag
import question_bank
from ai_schemas import ModelUsage
from database import BankPaper, BankQuestion, ModelInvocation


def question(number: int, subject: str | None, text: str, *, figures: int = 0, out_of_syllabus: bool = False,
             options=None, kind: str = "MCQ (Single Correct Answer)"):
    return qbank_parse.ParsedQuestion(
        number=number, subject=subject, out_of_syllabus=out_of_syllabus, kind=kind,
        text=text, options=[f"{text} option {k}" for k in "ABCD"] if options is None else options, page=1,
        rect=(30.0, 80.0, 500.0, 300.0), figure_rects=[(34.0, 120.0, 300.0, 250.0)] * figures,
        figure_slots=["B", "stem"][:figures],
    )


def paper(title: str = "NEET 2018", year: int = 2018, *, questions, answer_key=None, bonus=(), language="English"):
    return qbank_parse.ParsedPaper(
        title=title, slug=title.lower().replace(" ", "-"), exam="NEET", year=year, held_on=f"{year}-05-06",
        language=language, questions=questions,
        answer_key={q.number: ["A"] for q in questions} if answer_key is None else answer_key,
        bonus=list(bonus), warnings=[],
    )


class FakeBank:
    """Stands in for qbank_parse.parse / render and qbank_tag.tag_questions. `papers` maps file
    bytes to a ParsedPaper; numbers in `untagged` are left out by the tagger, `chapters` sets a
    question's chapter (default "Chapter <n>"), `subjects` its subject (default the printed one)
    and `notes` its solution note. The tagger returns the upper-cased text-layer stem, so a stored
    stem shows whether it was tagged, and a solution ending with the printed key it was sent."""

    def __init__(self) -> None:
        self.papers: dict[bytes, object] = {}
        self.untagged: set[int] = set()
        self.chapters: dict[int, str] = {}
        self.subjects: dict[int, str] = {}
        self.notes: dict[int, str] = {}
        self.keys: dict[int, list[str]] = {}
        self.calls = {"parse": 0, "render": 0, "tag": 0}

    def parse(self, data: bytes):
        self.calls["parse"] += 1
        if data not in self.papers:
            raise qbank_parse.UnsupportedLayout("not an ExamGOAL PYQ PDF")
        return self.papers[data]

    def render(self, data: bytes, questions, *, dpi: int = 150):
        self.calls["render"] += 1
        return {
            q.number: qbank_parse.RenderedQuestion(image=f"png {q.number}".encode(), figures=[b"fig"] * len(q.figure_rects))
            for q in questions
        }

    def tag(self, items, *, on_usage=None):
        self.calls["tag"] += 1
        self.out_of_syllabus = [i.number for i in items if i.out_of_syllabus]
        self.keys = {i.number: i.key for i in items}
        on_usage(ModelUsage(purpose="question_tag", provider="anthropic", model_requested="claude-sonnet-5-5",
                            input_tokens=1000, output_tokens=200))
        tags = {
            i.number: qbank_tag.Tagged(
                number=i.number, subject=self.subjects.get(i.number, i.subject_hint),
                chapter=self.chapters.get(i.number, f"Chapter {i.number}"), topic="Some topic",
                question_text=i.text.upper(), options=i.options, question_format="single_correct", difficulty="medium",
                solution=f"Steps. Answer: ({', '.join(i.key)})", solution_note=self.notes.get(i.number, ""),
                model="claude-sonnet-5-5",
            )
            for i in items if i.number not in self.untagged
        }
        return tags, [f"Q{n}: tagging failed" for n in sorted(self.untagged)]


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeBank:
    bank = FakeBank()
    monkeypatch.setattr(qbank_parse, "parse", bank.parse)
    monkeypatch.setattr(qbank_parse, "render", bank.render)
    monkeypatch.setattr(qbank_tag, "tag_questions", bank.tag)
    return bank


@pytest.fixture
def db():
    database.init_db()
    with database.SessionLocal() as session:
        yield session


def stored(db, slug: str, number: int) -> BankQuestion:
    return db.scalar(select(BankQuestion).join(BankQuestion.paper).where(BankPaper.slug == slug, BankQuestion.number == number))


def add_paper(db, year: int = 2018, language: str = "English") -> BankPaper:
    row = BankPaper(slug=f"neet-{year}", language=language, title=f"NEET {year}", exam="NEET", year=year,
                    file_sha256=f"{year}{language}".ljust(64, "0"), source_name=f"{year}.pdf")
    db.add(row)
    db.flush()
    return row


def add_question(db, paper_row: BankPaper, number: int, section: str, **fields) -> BankQuestion:
    """A stored question in `section`; its subject follows from the section."""
    row = BankQuestion(**{
        "paper_id": paper_row.id, "number": number, "qid": question_bank.question_id(paper_row.slug, paper_row.language, number),
        "subject": "Biology" if section in ("Botany", "Zoology", "Biology") else section, "section": section,
        "question_text": f"Q{number}", "answer": ["A"], "image_path": f"q{number}.png",
        "content_hash": f"{paper_row.id}-{number}", **fields,
    })
    db.add(row)
    db.flush()
    return row


@pytest.mark.parametrize("left,right", [
    ("2+1", "2-1"), ("2*1", "2/1"), ("2^1", "21"), ("2.1", "21"),
    ("x_1", "x1"), ("x=1", "x>1"), ("(2+1)*3", "2+1*3"), ("50%", "50"),
    ("√2", "2"), ("x≤1", "x≥1"), (r"\frac{1}{2}", r"\frac{12}{}"),
    ("f′(x)", "f(x)"), ("⟨x,y⟩", "x,y"), ("x⃗", "x"),
])
def test_content_hash_preserves_maths_operators_and_symbols(left, right):
    assert question_bank.content_hash(f"Evaluate ${left}$", ["1", "2", "3", "4"]) != question_bank.content_hash(
        f"Evaluate ${right}$", ["1", "2", "3", "4"])


@pytest.mark.parametrize("left,right", [
    (("Evaluate", ["1", "23"]), ("Evaluate", ["12", "3"])),
    (("ab", ["c"]), ("a", ["bc"])),
])
def test_content_hash_preserves_stem_and_option_boundaries(left, right):
    assert question_bank.content_hash(*left) != question_bank.content_hash(*right)


def test_content_hash_ignores_case_whitespace_markup_and_option_order():
    assert question_bank.content_hash("Evaluate `$2 + 1$`?", [" ONE ", "$2$", "THREE", "4"]) == question_bank.content_hash(
        "evaluate 2+1", ["4", "three", "2", "one"])
    assert question_bank.content_hash("", ["", "", "", ""]) == question_bank.EMPTY_HASH


def test_ingest_hashes_figure_bytes_and_slots(fake, db, monkeypatch, png_bytes):
    from tests.conftest import _png

    questions = [question(n, "Physics", "Which diagram is correct", figures=1) for n in range(1, 5)]
    questions.append(question(5, "Physics", "Which diagram is correct"))
    for q in questions[:3]:
        q.figure_slots = ["stem"]
    questions[3].figure_slots = ["A"]
    fake.papers[b"figures"] = paper(questions=questions)
    figures = {1: [png_bytes], 2: [_png(width=80)], 3: [png_bytes], 4: [png_bytes], 5: []}
    monkeypatch.setattr(qbank_parse, "render", lambda data, questions: {
        q.number: qbank_parse.RenderedQuestion(image=png_bytes, figures=figures[q.number]) for q in questions
    })

    report = question_bank.ingest(db, b"figures", filename="figures.pdf")

    rows = [stored(db, "neet-2018", n) for n in range(1, 6)]
    assert report["duplicates"] == 1
    assert rows[2].duplicate_of == rows[0].id
    assert all(rows[n].duplicate_of is None for n in (0, 1, 3, 4))
    assert len({row.content_hash for row in rows}) == 4


def test_ingest_stores_questions_pngs_answers_and_model_usage(fake, db, isolated_env):
    fake.papers[b"pdf-2018"] = paper(questions=[
        question(1, "Physics", "A block slides down a wedge", figures=1),
        question(2, "Chemistry", "Which gas is evolved"),
        question(3, "Biology", "Name the organelle", out_of_syllabus=True),
        question(4, "Biology", "Name the plant hormone", kind="MCQ (More than One Correct Answer)"),
        question(5, None, "Find the current"),  # no subject printed
    ], answer_key={1: ["B"], 2: ["A", "C"], 4: ["A", "D"]}, bonus=[3])
    fake.untagged = {2}
    fake.chapters = {3: "Human Reproduction", 4: "Plant Growth and Development", 5: "Current Electricity"}
    fake.subjects = {1: "Chemistry", 5: "Physics"}  # the printed subject wins; Claude's only when none is printed
    fake.notes = {4: "The printed key misses (B)."}

    report = question_bank.ingest(db, b"pdf-2018", filename="NEET 2018.pdf", source_url="https://example.test/2018")

    counts = {k: report[k] for k in ("status", "slug", "language", "questions", "answered", "with_figures", "tagged")}
    assert counts == {"status": "added", "slug": "neet-2018", "language": "English", "questions": 5,
                      "answered": 3, "with_figures": 1, "tagged": 4}
    assert "Q2: not tagged - stored with the text-layer text." in report["warnings"]
    bank_paper = db.scalar(select(BankPaper))
    assert (bank_paper.title, bank_paper.year, bank_paper.held_on, bank_paper.question_count) == ("NEET 2018", 2018, "2018-05-06", 5)
    assert (bank_paper.source_name, bank_paper.source_url) == ("NEET 2018.pdf", "https://example.test/2018")
    assert bank_paper.file_sha256 == hashing.sha256_bytes(b"pdf-2018") and bank_paper.warnings == report["warnings"]

    q1, q2, q3, q4, q5 = (stored(db, "neet-2018", n) for n in (1, 2, 3, 4, 5))
    assert (q1.question_text, q1.chapter, q1.difficulty, q1.answer) == ("A BLOCK SLIDES DOWN A WEDGE", "Chapter 1", "medium", ["B"])
    folder = q1.image_path.removesuffix("/q001.png")  # a new folder per ingest
    assert re.fullmatch(r"question_bank/neet-2018-en-[a-z0-9_]+", folder)
    assert q1.has_figure and q1.figure_paths == [f"{folder}/q001-fig1.png"] and q1.figure_slots == ["B"]
    # Claude was sent each printed key; its solution, note and model are stored with the fields it wrote.
    assert fake.keys == {1: ["B"], 2: ["A", "C"], 3: [], 4: ["A", "D"], 5: []}
    assert (q1.solution, q1.solution_note, q1.ai_model, q1.answer_type) == ("Steps. Answer: (B)", "", "claude-sonnet-5-5", "single")
    tagged = ["question_text", "options", "chapter", "topic", "question_format", "difficulty", "solution"]
    assert q1.ai_generated == tagged and q3.ai_generated == [*tagged, "section"]  # Zoology: from Claude's chapter
    assert (q4.answer_type, q4.solution_note) == ("multiple", "The printed key misses (B).")
    assert q4.ai_generated == [*tagged, "solution_note", "section"]
    assert (q5.subject, q5.section, q5.ai_generated) == ("Physics", "Physics", [*tagged, "subject", "section"])
    assert (q2.solution, q2.ai_generated, q2.ai_model, q2.answer_type) == ("", [], None, "single")  # untagged
    assert (q1.qid, q1.section, q1.page, q1.bbox) == ("neet-2018-q001", "Physics", 2, [0.0504, 0.095, 0.8404, 0.3563])
    artifacts = isolated_env / "artifacts"
    assert (artifacts / q1.image_path).read_bytes() == b"png 1" and (artifacts / q1.figure_paths[0]).read_bytes() == b"fig"
    # Untagged: kept, with the text-layer stem and no chapter or difficulty.
    assert (q2.question_text, q2.subject, q2.chapter, q2.difficulty, q2.answer) == ("Which gas is evolved", "Chemistry", "", None, ["A", "C"])
    assert q2.source_text.startswith("Which gas is evolved\n(A) Which gas is evolved option A\n(B) ")
    assert q3.out_of_syllabus and q3.bonus and q3.answer == [] and fake.out_of_syllabus == [3]
    # Biology is split into Botany and Zoology by chapter.
    assert [(q.qid, q.subject, q.section) for q in (q1, q2, q3, q4)] == [
        ("neet-2018-q001", "Physics", "Physics"), ("neet-2018-q002", "Chemistry", "Chemistry"),
        ("neet-2018-q003", "Biology", "Zoology"), ("neet-2018-q004", "Biology", "Botany"),
    ]
    (usage,) = db.scalars(select(ModelInvocation)).all()
    assert usage.purpose == "question_tag" and usage.submission_id is None and usage.cost_inr > 0


def test_every_biology_chapter_is_botany_or_zoology():
    chapters = set(analytics.load_matrix("NEET")["syllabus"]["Biology"]) | set(qbank_tag.NCERT_DROPPED["Biology"])
    assert set(question_bank.BIOLOGY_SECTIONS) == chapters  # all mapped, no misspelt extras
    assert set(question_bank.BIOLOGY_SECTIONS.values()) == {"Botany", "Zoology"}
    pairs = [("Biology", "Plant Kingdom"), ("Biology", "Human Reproduction"), ("Biology", ""), ("Physics", "Optics"),
             ("Biology", "Biological Classification")]  # viruses, viroids and prions are taught there
    assert [question_bank.section_of(*pair) for pair in pairs] == ["Botany", "Zoology", "Biology", "Physics", "Botany"]
    assert question_bank.question_id("neet-2018", "Hindi", 42) == "neet-2018-hi-q042"


@pytest.mark.parametrize("subject,chapter,out_of_syllabus,section,reason", [
    ("Physics", "Chapter 1", False, "Physics", "Chapter is not in the subject syllabus"),
    ("Physics", "", False, "Physics", "Chapter is not in the subject syllabus"),
    ("Physics", "Human Reproduction", False, "Physics", "Chapter belongs to Biology"),
    ("Chemistry", "Current Electricity", True, "Chemistry", "Chapter belongs to Physics"),
    ("Physics", "Hydrogen", True, "Physics", "Chapter belongs to Chemistry"),
    ("Physics", "Digestion and Absorption", True, "Physics", "Chapter belongs to Biology"),
    ("Biology", "Communication Systems", True, "Biology",
     "Biology section is unresolved; Chapter belongs to Physics"),
    ("Biology", "Unlisted Biology Chapter", False, "Biology",
     "Biology section is unresolved; Chapter is not in the subject syllabus"),
    ("Biology", "", True, "Biology", "Biology section is unresolved"),
    ("Biology", "Ecosystem", False, "Botany", ""),
    ("Biology", "Human Reproduction", False, "Zoology", ""),
    ("Biology", "Biomolecules", False, "Zoology", ""),
    ("Chemistry", "Biomolecules (Chemistry)", False, "Chemistry", ""),
    ("Biology", "Transport in Plants", True, "Botany", ""),
    ("Chemistry", "Hydrogen", False, "Chemistry", "Chapter is not in the subject syllabus"),
    ("Physics", "A legacy chapter", True, "Physics", ""),
    ("Chemistry", "", True, "Chemistry", ""),
])
def test_ingest_flags_chapter_and_biology_section_problems(fake, db, subject, chapter, out_of_syllabus, section, reason):
    fake.papers[b"review"] = paper(questions=[question(1, subject, "A question", out_of_syllabus=out_of_syllabus)])
    fake.chapters = {1: chapter}

    question_bank.ingest(db, b"review", filename="review.pdf")

    row = stored(db, "neet-2018", 1)
    assert (row.subject, row.chapter, row.section, row.out_of_syllabus) == (subject, chapter, section, out_of_syllabus)
    assert row.needs_review == reason
    assert row.solution_note == "" and "needs_review" not in row.ai_generated


@pytest.mark.parametrize("options,slots,reason", [
    (["", "B", "C", "D"], [], "Empty options without figures: A"),
    (["", "B", "C", "D"], ["stem"], "Empty options without figures: A"),
    (["", "B", "C", "D"], ["B"], "Empty options without figures: A"),
    (["", "B", "C", "D"], ["A"], ""),
    (["A", " \t", "C", ""], ["B", "stem"], "Empty options without figures: D"),
    (["A", " \t", "C", ""], ["B", "D"], ""),
    (["", "", "", ""], ["stem"], "Empty options without figures: A, B, C, D"),
])
def test_ingest_empty_options_require_figures_for_their_own_slots(fake, db, options, slots, reason):
    parsed = question(1, "Physics", "Choose the correct diagram", options=options, figures=len(slots))
    parsed.figure_slots = slots
    fake.papers[b"options"] = paper(questions=[parsed])
    fake.chapters = {1: "Laws of Motion"}

    question_bank.ingest(db, b"options", filename="options.pdf")

    row = stored(db, "neet-2018", 1)
    assert (row.options, row.figure_slots, row.has_figure) == (options, slots, bool(slots))
    assert len(row.figure_paths) == len(slots)
    assert row.needs_review == reason and row.solution_note == ""


def test_ingest_reviews_stored_subject_text_and_options_without_changing_solution_provenance(fake, db, monkeypatch):
    fake.papers[b"stored-fields"] = paper(questions=[
        question(1, "Physics", "Printed physics stem"),
        question(2, None, "Unreadable source options", options=["", "", "", ""]),
        question(3, "Physics", "Printed options are readable"),
    ])
    fake.subjects = {1: "Chemistry", 2: "Physics"}
    fake.chapters = {1: "Some Basic Concepts of Chemistry", 2: "Laws of Motion", 3: "Laws of Motion"}
    fake.notes = {1: "The printed key needs checking."}

    def tag_stored_fields(items, *, on_usage=None):
        tags, warnings = fake.tag(items, on_usage=on_usage)
        for number, tag in tags.items():
            tag.question_text = f"Restored stem {number}"
        tags[2].options = ["Restored A", "Restored B", "Restored C", "Restored D"]
        tags[3].options = ["", "B", "C", "D"]
        return tags, warnings

    observed = []
    review_reason = question_bank._review_reason

    def observe_review(row, syllabus):
        observed.append((row.subject, row.question_text, list(row.options)))
        return review_reason(row, syllabus)

    monkeypatch.setattr(qbank_tag, "tag_questions", tag_stored_fields)
    monkeypatch.setattr(question_bank, "_review_reason", observe_review)

    question_bank.ingest(db, b"stored-fields", filename="stored-fields.pdf")

    rows = [stored(db, "neet-2018", n) for n in (1, 2, 3)]
    assert observed == [(row.subject, row.question_text, row.options) for row in rows]
    assert [row.question_text for row in rows] == ["Restored stem 1", "Restored stem 2", "Restored stem 3"]
    assert (rows[0].subject, rows[1].subject) == ("Physics", "Physics")
    assert [row.needs_review for row in rows] == [
        "Chapter belongs to Chemistry", "", "Empty options without figures: A",
    ]
    assert rows[1].source_text.startswith("Unreadable source options\n(A) \n(B) ")
    assert [row.solution_note for row in rows] == ["The printed key needs checking.", "", ""]
    assert all(row.solution == "Steps. Answer: (A)" for row in rows)
    assert all("needs_review" not in row.ai_generated for row in rows)
    assert ["solution_note" in row.ai_generated for row in rows] == [True, False, False]


def test_same_file_or_same_paper_is_skipped_before_render_and_tagging(fake, db):
    fake.papers[b"pdf-a"] = fake.papers[b"pdf-a-again"] = paper(questions=[question(1, "Physics", "q one")])
    fake.papers[b"pdf-hindi"] = paper(questions=[question(1, "Physics", "q one")], language="Hindi")
    assert question_bank.ingest(db, b"pdf-a", filename="a.pdf")["status"] == "added"
    before = dict(fake.calls)

    same_file = question_bank.ingest(db, b"pdf-a", filename="copy of a.pdf")
    assert (same_file["status"], same_file["slug"], same_file["language"]) == ("duplicate_file", "neet-2018", "English")
    assert fake.calls["parse"] == before["parse"]  # decided on the file hash alone
    assert question_bank.ingest(db, b"pdf-a-again", filename="a (1).pdf")["status"] == "duplicate_paper"
    assert question_bank.ingest(db, b"pdf-hindi", filename="hi.pdf")["status"] == "skipped_language"
    unsupported = question_bank.ingest(db, b"not a paper", filename="x.pdf")
    assert unsupported["status"] == "unsupported" and unsupported["warnings"] == ["not an ExamGOAL PYQ PDF"]

    assert (fake.calls["render"], fake.calls["tag"]) == (before["render"], before["tag"])
    assert len(db.scalars(select(BankPaper)).all()) == 1


def test_cross_paper_duplicates_survive_replacing_the_original(fake, db, isolated_env):
    shared = "Which of the following is a greenhouse gas"
    blank = ["", "", "", ""]  # nothing readable: never a duplicate
    fake.papers[b"2018"] = paper(questions=[
        question(1, "Biology", shared), question(2, "Biology", "only in 2018"), question(3, "Physics", "", options=blank),
    ])
    fake.papers[b"2019"] = paper("NEET 2019", 2019, questions=[
        # punctuation ignored, options matched in any order
        question(5, "Biology", shared + "?", options=[f"{shared} option {k}" for k in "DCBA"]),
        question(6, "Physics", "", options=blank),
    ])
    fake.papers[b"2018-v2"] = paper(questions=[question(1, "Biology", shared), question(2, "Biology", "only in 2018, fixed")])
    question_bank.ingest(db, b"2018", filename="2018.pdf")
    assert question_bank.ingest(db, b"2019", filename="2019.pdf")["duplicates"] == 1
    assert stored(db, "neet-2019", 5).duplicate_of == stored(db, "neet-2018", 1).id
    assert stored(db, "neet-2019", 6).duplicate_of is None
    before = {n: (stored(db, "neet-2018", n).id, stored(db, "neet-2018", n).qid) for n in (1, 2)}
    old_folder = isolated_env / "artifacts" / Path(stored(db, "neet-2018", 1).image_path).parent

    report = question_bank.ingest(db, b"2018-v2", filename="2018 v2.pdf", replace=True)

    assert (report["status"], report["questions"], report["duplicates"]) == ("added", 2, 1)
    assert not old_folder.exists()  # the old PNG folder went with the old rows
    assert (isolated_env / "artifacts" / stored(db, "neet-2018", 1).image_path).read_bytes() == b"png 1"
    db.expire_all()
    (new_2018,) = db.scalars(select(BankPaper).where(BankPaper.slug == "neet-2018")).all()
    assert new_2018.file_sha256 == hashing.sha256_bytes(b"2018-v2")
    assert stored(db, "neet-2018", 2).question_text == "ONLY IN 2018, FIXED"
    # New rows, same public ids.
    after = {n: (stored(db, "neet-2018", n).id, stored(db, "neet-2018", n).qid) for n in (1, 2)}
    assert [qid for _, qid in after.values()] == [qid for _, qid in before.values()] == ["neet-2018-q001", "neet-2018-q002"]
    assert not {row_id for row_id, _ in after.values()} & {row_id for row_id, _ in before.values()}
    # The 2019 copy is now the original; the re-ingested 2018 question points at it.
    assert stored(db, "neet-2019", 5).duplicate_of is None
    assert stored(db, "neet-2018", 1).duplicate_of == stored(db, "neet-2019", 5).id


def test_a_failed_replace_keeps_the_stored_paper_its_pngs_and_the_model_usage(fake, db, isolated_env, monkeypatch):
    fake.papers[b"2018"] = paper(questions=[question(1, "Physics", "p one")])
    fake.papers[b"2018-v2"] = paper(questions=[question(1, "Physics", "p one, fixed")])
    question_bank.ingest(db, b"2018", filename="2018.pdf")
    bank_dir = isolated_env / "artifacts" / "question_bank"
    old_png = isolated_env / "artifacts" / stored(db, "neet-2018", 1).image_path

    def fail_after_usage(items, *, on_usage=None):  # e.g. a configuration error in a later batch
        fake.tag(items, on_usage=on_usage)
        raise RuntimeError("tagging failed")

    for broken, error in [
        ((qbank_tag, "tag_questions", fail_after_usage), RuntimeError),
        ((qbank_parse, "render", lambda data, questions, **_: {  # a PNG that cannot be written
            q.number: qbank_parse.RenderedQuestion(image=None, figures=[]) for q in questions
        }), TypeError),
    ]:
        with monkeypatch.context() as patch:
            patch.setattr(*broken)
            with pytest.raises(error):
                question_bank.ingest(db, b"2018-v2", filename="2018 v2.pdf", replace=True)
        db.rollback()  # as the CLI does
        assert stored(db, "neet-2018", 1).question_text == "P ONE" and old_png.read_bytes() == b"png 1"
        assert [path.name for path in bank_dir.iterdir()] == [old_png.parent.name]  # no half-written folder
    assert len(db.scalars(select(ModelInvocation)).all()) == 3  # every tagging call is kept


def test_cli_replace_with_two_files_of_one_paper_at_once_keeps_one_paper_and_its_pngs(fake, db, tmp_path, capsys,
                                                                                     monkeypatch, isolated_env):
    for name, text in [(b"old", "old"), (b"new-a", "a"), (b"new-b", "b")]:
        fake.papers[name] = paper(questions=[question(1, "Physics", text), question(2, "Physics", f"{text} two")])
    fake.papers[b"2019"] = paper("NEET 2019", 2019, questions=[question(1, "Physics", "other")])
    question_bank.ingest(db, b"old", filename="old.pdf")
    question_bank.ingest(db, b"2019", filename="2019.pdf")  # so the replaced paper's row id is not reused
    together = threading.Barrier(2, timeout=10)  # both files are tagged before either is stored

    def tag_together(items, *, on_usage=None):
        together.wait()
        return fake.tag(items, on_usage=on_usage)

    monkeypatch.setattr(qbank_tag, "tag_questions", tag_together)
    files = []
    for name in ("new-a", "new-b"):
        (tmp_path / f"{name}.pdf").write_bytes(name.encode())
        files.append(str(tmp_path / f"{name}.pdf"))

    assert question_bank.main(["ingest", *files, "--jobs", "2", "--replace"]) == 0
    assert "failed" not in capsys.readouterr().out
    db.expire_all()
    (stored_paper,) = db.scalars(select(BankPaper).where(BankPaper.slug == "neet-2018")).all()
    rows = db.scalars(select(BankQuestion)).all()
    assert sorted((row.paper.slug, row.number) for row in rows) == [("neet-2018", 1), ("neet-2018", 2), ("neet-2019", 1)]
    artifacts = isolated_env / "artifacts"
    assert all((artifacts / path).is_file() for row in rows for path in [row.image_path, *row.figure_paths])
    assert len(list((artifacts / "question_bank").iterdir())) == 2  # no orphaned folder
    assert len(db.scalars(select(ModelInvocation)).all()) == fake.calls["tag"] == 4


def test_a_repeated_question_is_drawn_from_its_first_copy_that_passes_the_filters(fake, db):
    shared = "Which of the following is a greenhouse gas"
    fake.papers[b"2010"] = paper("AIPMT 2010", 2010, questions=[question(1, "Physics", shared), question(2, "Physics", "moon")],
                                 bonus=[2])
    fake.papers[b"2016"] = paper("NEET 2016", 2016, questions=[question(1, "Physics", "moon")])  # answered here
    fake.papers[b"2019"] = paper("NEET 2019", 2019, questions=[question(7, "Physics", shared)])
    fake.chapters = {1: "Laws of Motion", 2: "Gravitation", 7: "Laws of Motion"}
    for name in (b"2010", b"2016", b"2019"):  # the 2010 rows are the stored originals
        question_bank.ingest(db, name, filename=f"{name.decode()}.pdf")

    assert {q.qid for q in question_bank.mock_test(db, blueprint={"Physics": 2})} == {"aipmt-2010-q001", "neet-2016-q001"}
    recent = question_bank.mock_test(db, blueprint={"Physics": 2}, years=(2015, 2020))
    assert {q.qid for q in recent} == {"neet-2016-q001", "neet-2019-q007"}
    with pytest.raises(question_bank.NotEnoughQuestions, match="need 3 questions, have 2"):  # one copy per question
        question_bank.mock_test(db, blueprint={"Physics": 3})


def test_mock_test_excludes_structural_and_solution_flags_unless_requested(fake, db):
    fake.papers[b"flagged"] = paper(questions=[question(n, "Physics", f"Question {n}") for n in range(1, 5)])
    fake.chapters = {1: "Laws of Motion", 2: "Chapter 2", 3: "Laws of Motion", 4: "Chapter 4"}
    fake.notes = {3: "The printed key looks wrong.", 4: "The answer is ambiguous."}
    question_bank.ingest(db, b"flagged", filename="flagged.pdf")

    assert [q.qid for q in question_bank.mock_test(db, blueprint={"Physics": 1})] == ["neet-2018-q001"]
    with pytest.raises(question_bank.NotEnoughQuestions, match="Physics: need 2 questions, have 1"):
        question_bank.mock_test(db, blueprint={"Physics": 2})
    with pytest.raises(question_bank.NotEnoughQuestions, match="Physics: need 2 questions, have 1"):
        question_bank.mock_test(db, blueprint={"Physics": 2}, include_out_of_syllabus=True)
    assert {q.qid for q in question_bank.mock_test(db, blueprint={"Physics": 4}, include_flagged=True)} == {
        "neet-2018-q001", "neet-2018-q002", "neet-2018-q003", "neet-2018-q004",
    }
    assert {q.qid for q in question_bank.mock_test(
        db, blueprint={"Physics": 3}, include_flagged=True, exclude_qids=["neet-2018-q002"],
    )} == {"neet-2018-q001", "neet-2018-q003", "neet-2018-q004"}


def test_mock_test_draws_answered_english_originals(db):
    english, hindi = add_paper(db), add_paper(db, language="Hindi")
    physics = [add_question(db, english, n, "Physics") for n in range(1, 5)]
    biology = [add_question(db, english, n, section) for n, section in zip(range(5, 13), ["Botany", "Zoology"] * 4)]
    add_question(db, english, 20, "Physics", out_of_syllabus=True)
    add_question(db, english, 21, "Physics", answer=[])
    add_question(db, english, 22, "Physics", bonus=True)
    add_question(db, english, 23, "Physics", duplicate_of=physics[0].id, content_hash=physics[0].content_hash)
    add_question(db, hindi, 24, "Physics")
    add_question(db, english, 25, "Physics", solution_note="The printed answer looks wrong.")  # drawn only when asked
    db.commit()

    test = question_bank.mock_test(db, blueprint={"Physics": 4, "Biology": 3}, seed=7)
    assert [q.section for q in test[:4]] == ["Physics"] * 4
    assert {q.id for q in test[:4]} == {q.id for q in physics}  # nothing else qualifies
    assert {q.id for q in test[4:]} <= {q.id for q in biology} and len(test) == 7
    assert test[0].paper.slug == "neet-2018"
    assert [q.id for q in question_bank.mock_test(db, blueprint={"Physics": 4, "Biology": 3}, seed=7)] == [q.id for q in test]

    with pytest.raises(ValueError, match="Physics: need 5 questions, have 4"):
        question_bank.mock_test(db, blueprint={"Physics": 5})
    assert len(question_bank.mock_test(db, blueprint={"Physics": 5}, include_out_of_syllabus=True)) == 5
    assert "neet-2018-q025" in {q.qid for q in question_bank.mock_test(db, blueprint={"Physics": 5}, include_flagged=True)}
    assert len(question_bank.mock_test(db, blueprint={"Physics": 6}, include_out_of_syllabus=True, include_flagged=True)) == 6
    with pytest.raises(ValueError, match="Physics: need 4 questions, have 3"):  # its copy (Q23) is excluded too
        question_bank.mock_test(db, blueprint={"Physics": 4}, exclude_qids=[physics[0].qid])
    with pytest.raises(ValueError, match="Biology: need 1 questions, have 0"):
        question_bank.mock_test(db, blueprint={"Biology": 1}, years=(2019, 2024))


def test_mock_test_chapter_filter_keeps_unfiltered_blueprint_subjects(db):
    bank = add_paper(db)
    chosen = add_question(db, bank, 1, "Physics", chapter="Kinematics")
    add_question(db, bank, 2, "Physics", chapter="Optics")
    chemistry = add_question(db, bank, 3, "Chemistry", chapter="Hydrogen")
    botany = add_question(db, bank, 4, "Botany", chapter="Plant Kingdom")
    add_question(db, bank, 5, "Zoology", chapter="Human Health")
    db.commit()
    rows = question_bank.mock_test(db, blueprint={"Physics": 1, "Chemistry": 1, "Biology": 1},
                                   chapters=["Kinematics"], seed=7)
    assert rows[0].qid == chosen.qid and rows[1].qid == chemistry.qid and len(rows) == 3
    rows = question_bank.mock_test(db, blueprint={"Physics": 1, "Biology": 1},
                                   chapters=["Plant Kingdom"], seed=7)
    assert rows[1].qid == botany.qid


def test_mock_test_patterns_have_the_real_exam_counts(db):
    bank = add_paper(db)
    sizes = {"Physics": 50, "Chemistry": 50, "Botany": 50, "Zoology": 49, "Biology": 2}  # Biology: chapter not split
    number = 0
    for section, size in sizes.items():
        for _ in range(size):
            number += 1
            add_question(db, bank, number, section)
    db.commit()

    neet = question_bank.mock_test(db, seed=1)
    assert [q.section for q in neet] == ["Physics"] * 45 + ["Chemistry"] * 45 + ["Botany"] * 45 + ["Zoology"] * 45
    assert len({q.qid for q in neet}) == 180
    assert Counter(q.section for q in question_bank.mock_test(db, pattern="aipmt-mains", seed=1)) == {
        "Physics": 30, "Chemistry": 30, "Botany": 30, "Zoology": 30,
    }
    with pytest.raises(question_bank.NotEnoughQuestions, match="Zoology: need 50 questions, have 49"):
        question_bank.mock_test(db, pattern="neet-200")
    # A practice test: the blueprint replaces the pattern; Biology takes every Biology question.
    assert [q.section for q in question_bank.mock_test(db, blueprint={"Physics": 20})] == ["Physics"] * 20
    assert Counter(q.section for q in question_bank.mock_test(db, blueprint={"Biology": 101})) == {
        "Botany": 50, "Zoology": 49, "Biology": 2,
    }
    with pytest.raises(ValueError, match="Biology: need 102 questions, have 101"):
        question_bank.mock_test(db, blueprint={"Biology": 102})
    for bad, message in [
        ({"pattern": "jee"}, "unknown pattern 'jee'"),
        ({"blueprint": {"Maths": 5}}, "unknown section 'Maths'"),
        ({"blueprint": {"Physics": 0}}, "at least 1"),
        ({"blueprint": {}}, "names no section"),
        ({"blueprint": {"Biology": 5, "Botany": 5}}, "Biology already includes Botany and Zoology"),
        ({"years": (2020, 2018)}, "from <= to"),
    ]:
        with pytest.raises(ValueError, match=message) as error:
            question_bank.mock_test(db, **bad)
        assert not isinstance(error.value, question_bank.NotEnoughQuestions)


def test_mock_test_filters_by_chapter_difficulty_year_and_seen_questions(db):
    number = 0
    for year in (2016, 2020):
        bank = add_paper(db, year)
        for chapter in ("Ray Optics and Optical Instruments", "Kinematics"):
            for difficulty in ("easy", "medium", "hard"):
                for _ in range(2):
                    number += 1
                    add_question(db, bank, number, "Physics", chapter=chapter, difficulty=difficulty)
    db.commit()
    optics = {"chapters": ["Ray Optics and Optical Instruments"], "difficulties": ["easy", "medium"]}

    drawn = question_bank.mock_test(db, blueprint={"Physics": 8}, **optics)  # 2 years x 2 difficulties x 2
    assert {(q.chapter, q.difficulty) for q in drawn} == {
        ("Ray Optics and Optical Instruments", "easy"), ("Ray Optics and Optical Instruments", "medium"),
    }
    with pytest.raises(ValueError, match="Physics: need 9 questions, have 8"):
        question_bank.mock_test(db, blueprint={"Physics": 9}, **optics)
    with pytest.raises(ValueError, match="have 6"):
        question_bank.mock_test(db, blueprint={"Physics": 7}, exclude_qids=[q.qid for q in drawn[:2]], **optics)
    recent = question_bank.mock_test(db, blueprint={"Physics": 12}, years=(2020, 2024))
    assert {q.paper.year for q in recent} == {2020}
    with pytest.raises(ValueError, match="have 12"):
        question_bank.mock_test(db, blueprint={"Physics": 13}, years=(2020, 2024))


def test_cli_ingests_a_folder_and_writes_a_mock_test(fake, tmp_path, capsys):
    fake.papers[b"2018"] = paper(questions=[question(1, "Physics", "p one"), question(2, "Biology", "b one", figures=1)])
    fake.chapters = {1: "Laws of Motion", 2: "Ecosystem"}
    folder = tmp_path / "papers"
    folder.mkdir()
    (folder / "a.pdf").write_bytes(b"2018")
    (folder / "b.pdf").write_bytes(b"2018")

    assert question_bank.main(["ingest", str(folder)]) == 0
    assert capsys.readouterr().out.splitlines() == [
        "added neet-2018 (English): 2 questions, 2 answered, 1 with figures, 0 duplicates",
        "duplicate_file neet-2018 (English) [b.pdf]",
        "total: 2 file(s), 1 added, 2 questions",
    ]
    tagged = fake.calls["tag"]
    assert question_bank.main(["ingest", str(folder), "--replace"]) == 0  # the identical copy is not tagged again
    assert capsys.readouterr().out.splitlines()[1:] == [
        "duplicate_file neet-2018 (English) [b.pdf]", "total: 2 file(s), 1 added, 2 questions",
    ]
    assert fake.calls["tag"] == tagged + 1

    out = tmp_path / "mock.json"
    assert question_bank.main(["mock", "--seed", "3", "--blueprint", "Physics=1,Biology=1", "--out", str(out)]) == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    assert (data["blueprint"], data["seed"]) == ({"Physics": 1, "Biology": 1}, 3)
    assert [(q["qid"], q["paper"], q["number"], q["section"], q["answer"]) for q in data["questions"]] == [
        ("neet-2018-q001", "neet-2018", 1, "Physics", ["A"]), ("neet-2018-q002", "neet-2018", 2, "Botany", ["A"]),
    ]
    assert re.fullmatch(r"question_bank/neet-2018-en-[a-z0-9_]+/q002-fig1\.png", data["questions"][1]["figure_paths"][0])
    capsys.readouterr()
    assert question_bank.main(["mock", "--chapters", "Ecosystem", "--difficulties", "easy,medium", "--blueprint", "Botany=1"]) == 0
    assert [q["chapter"] for q in json.loads(capsys.readouterr().out)["questions"]] == ["Ecosystem"]
    assert question_bank.main(["mock"]) == 1  # the default NEET pattern needs 45 per section
    assert "Physics: need 45 questions, have 1; Chemistry: need 45 questions, have 0; Botany: need 45 questions, have 1; "         "Zoology: need 45 questions, have 0" in capsys.readouterr().err  # every short section at once


def test_cli_review_list_writes_the_union_of_flags_to_stdout_and_csv(db, tmp_path, capsys):
    english, hindi = add_paper(db), add_paper(db, language="Hindi")
    add_question(db, english, 1, "Physics", chapter="Laws of Motion")
    structural = add_question(db, english, 2, "Physics", chapter="Laws of Motion",
                              needs_review="Empty options without figures: A, B")
    flagged = [
        structural,
        add_question(db, english, 3, "Chemistry", chapter="Equilibrium",
                     solution_note='Check "A", then compare\nwith the printed key.'),
        add_question(db, english, 4, "Biology", chapter="Unknown chapter",
                     needs_review="Biology section is unresolved", solution_note="No unique answer."),
        add_question(db, english, 5, "Physics", chapter="Laws of Motion", duplicate_of=structural.id,
                     content_hash=structural.content_hash, needs_review=structural.needs_review),
        add_question(db, english, 6, "Chemistry", chapter="Hydrogen", bonus=True, solution_note="Bonus question."),
        add_question(db, english, 7, "Physics", chapter="Old chapter", out_of_syllabus=True,
                     needs_review="Empty options without figures: C"),
        add_question(db, english, 8, "Physics", chapter="Laws of Motion", answer=[], solution_note="No printed answer."),
        add_question(db, hindi, 9, "Physics", chapter="Laws of Motion", needs_review="Empty options without figures: D"),
    ]
    add_question(db, english, 10, "Physics", bonus=True, out_of_syllabus=True, answer=[])
    db.commit()
    columns = ["qid", "paper", "number", "section", "chapter", "needs_review", "solution_note"]
    expected = [
        dict(zip(columns, (row.qid, "neet-2018", str(row.number), row.section, row.chapter,
                           row.needs_review, row.solution_note)))
        for row in sorted(flagged, key=lambda row: row.qid)
    ]

    assert question_bank.main(["review-list"]) == 0
    captured = capsys.readouterr()
    reader = csv.DictReader(io.StringIO(captured.out))
    assert reader.fieldnames == columns and list(reader) == expected
    assert captured.err == ""

    output = tmp_path / "review.csv"
    assert question_bank.main(["review-list", "--out", str(output)]) == 0
    captured = capsys.readouterr()
    assert captured.out == captured.err == ""
    with output.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        assert reader.fieldnames == columns and list(reader) == expected


def test_cli_ingest_jobs_runs_papers_at_the_same_time(fake, db, tmp_path, capsys, monkeypatch):
    fake.papers[b"2018"] = paper(questions=[question(1, "Physics", "shared")])
    fake.papers[b"2019"] = paper("NEET 2019", 2019, questions=[question(1, "Physics", "shared"), question(2, "Chemistry", "c")])
    together = threading.Barrier(2, timeout=10)  # passes only when both papers are being tagged at once

    def tag_together(items, *, on_usage=None):
        together.wait()
        return fake.tag(items, on_usage=on_usage)

    monkeypatch.setattr(qbank_tag, "tag_questions", tag_together)
    files = []
    for name in ("2018", "2019"):
        (tmp_path / f"{name}.pdf").write_bytes(name.encode())
        files.append(str(tmp_path / f"{name}.pdf"))

    assert question_bank.main(["ingest", *files, "--jobs", "2"]) == 0
    lines = capsys.readouterr().out.splitlines()
    assert sorted(line.split(":")[0] for line in lines[:2]) == ["added neet-2018 (English)", "added neet-2019 (English)"]
    assert lines[2] == "total: 2 file(s), 2 added, 3 questions"
    # The paper committed second points its copy at the first one's.
    copies = db.scalars(select(BankQuestion).where(BankQuestion.question_text == "SHARED").order_by(BankQuestion.id)).all()
    assert [q.duplicate_of for q in copies] == [None, copies[0].id]


def test_cli_jobs_never_meet_on_the_sqlite_write_lock(fake, tmp_path, capsys, monkeypatch):
    """Regression: under --jobs 4, model-usage inserts failed with 'database is locked' while another
    paper's write transaction was open. Every database write of an ingest holds _WRITE_LOCK, so two
    papers pass even when SQLite does not wait at all: paper B finishes tagging while paper A's
    write transaction is open."""
    create_engine = database.create_engine
    monkeypatch.setattr(database, "create_engine", lambda url, **kw: create_engine(
        url, **{**kw, "connect_args": {**kw["connect_args"], "timeout": 0}}))
    database.dispose_engine()  # rebuilt below without a busy timeout
    fake.papers[b"2018"] = paper(questions=[question(1, "Physics", "a one")])
    fake.papers[b"2019"] = paper("NEET 2019", 2019, questions=[question(1, "Physics", "b one")])
    writing = threading.Event()
    hash_of = question_bank.content_hash

    def slow_hash(text, options, **kwargs):  # called inside the paper's write transaction
        if text == "A ONE":
            writing.set()
            time.sleep(0.3)
        return hash_of(text, options, **kwargs)

    def tag(items, *, on_usage=None):
        if items[0].text == "b one":
            assert writing.wait(10)
        return fake.tag(items, on_usage=on_usage)

    monkeypatch.setattr(question_bank, "content_hash", slow_hash)
    monkeypatch.setattr(qbank_tag, "tag_questions", tag)
    files = []
    for name in ("2018", "2019"):
        (tmp_path / f"{name}.pdf").write_bytes(name.encode())
        files.append(str(tmp_path / f"{name}.pdf"))

    assert question_bank.main(["ingest", *files, "--jobs", "2"]) == 0, capsys.readouterr().out
    assert capsys.readouterr().out.splitlines()[-1] == "total: 2 file(s), 2 added, 2 questions"
    with database.SessionLocal() as session:
        assert len(session.scalars(select(ModelInvocation)).all()) == 2


SOLUTION_COLUMNS = ("figure_slots", "answer_type", "solution", "solution_note", "needs_review", "ai_generated", "ai_model")


@pytest.mark.parametrize("migrated", [False, True], ids=["new-bank", "existing-bank"])
def test_review_column_defaults_and_pool_covering_index(isolated_env, migrated):
    database.init_db()
    with database.SessionLocal() as session:
        row = add_question(session, add_paper(session), 1, "Physics")
        session.commit()
        assert row.needs_review == ""
    database.dispose_engine()
    path = isolated_env / "test.db"
    if migrated:
        old_index = [column for column in database.POOL_INDEX_COLUMNS if column != "needs_review"]
        with closing(sqlite3.connect(path)) as conn:
            conn.execute('DROP INDEX "ix_bank_questions_pool"')
            conn.execute('ALTER TABLE bank_questions DROP COLUMN "needs_review"')
            conn.execute(f'CREATE INDEX "ix_bank_questions_pool" ON bank_questions ({", ".join(old_index)})')
            conn.commit()
    database.init_db()
    engine = database.get_engine()
    statements = []

    def capture(_conn, _cursor, sql, parameters, *_):
        statements.append((sql, parameters))

    event.listen(engine, "before_cursor_execute", capture)
    try:
        with database.SessionLocal() as session:
            assert [q.qid for q in question_bank.mock_test(session, blueprint={"Physics": 1})] == ["neet-2018-q001"]
            pool, parameters = statements[0]
            plan = " ".join(row[3] for row in session.connection().exec_driver_sql(
                f"EXPLAIN QUERY PLAN {pool}", parameters,
            ))
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    with closing(sqlite3.connect(path)) as conn:
        column = next(row for row in conn.execute('PRAGMA table_info("bank_questions")') if row[1] == "needs_review")
        assert column[4] == "''"
        assert conn.execute("SELECT needs_review FROM bank_questions").fetchall() == [("",)]
        index = [row[2] for row in conn.execute('PRAGMA index_info("ix_bank_questions_pool")')]
    assert index == list(database.POOL_INDEX_COLUMNS) and "needs_review" in index
    assert "USING COVERING INDEX ix_bank_questions_pool" in plan, plan


def test_a_bank_from_before_solutions_migrates_and_serves_defaults(isolated_env, monkeypatch):
    """init_db adds solution, review and provenance columns and rebuilds the covering pool
    index. Old rows are drawn and served with the defaults."""
    database.init_db()
    with database.SessionLocal() as session:
        add_question(session, add_paper(session), 1, "Physics")
        session.commit()
    database.dispose_engine()
    path = isolated_env / "test.db"
    old_index = [c for c in database.POOL_INDEX_COLUMNS if c not in SOLUTION_COLUMNS]
    with closing(sqlite3.connect(path)) as conn:
        conn.execute('DROP INDEX "ix_bank_questions_pool"')
        for column in SOLUTION_COLUMNS:
            conn.execute(f'ALTER TABLE bank_questions DROP COLUMN "{column}"')
        conn.execute(f'CREATE INDEX "ix_bank_questions_pool" ON bank_questions ({", ".join(old_index)})')
        conn.commit()

    monkeypatch.setenv("OCR_CONFIDENCE_THRESHOLD", "0.80")
    from fastapi.testclient import TestClient

    import main
    from tests.test_contract import check_interface

    with TestClient(main.app) as client:  # start-up runs init_db
        response = client.post("/api/question-bank/tests", json={"blueprint": {"Physics": 1}})
        assert response.status_code == 200, response.text
        check_interface(response.json(), "MockTest")
        (q,) = response.json()["questions"]
        assert (q["answer_type"], q["figure_slots"], q["ai_generated"], q["ai_model"]) == ("single", [], [], None)
        assert response.json()["solutions"] == {}

        statements: list[str] = []
        engine = database.get_engine()
        listen = lambda _conn, _cursor, sql, *_: statements.append(sql)  # noqa: E731
        event.listen(engine, "before_cursor_execute", listen)
        with database.SessionLocal() as session:
            question_bank.mock_test(session, blueprint={"Physics": 1}, chapters=["", "x"], years=(2000, 2030),
                                    exclude_qids=["neet-2018-q009"])
            pool = statements[0]
            plan = " ".join(row[3] for row in session.connection().exec_driver_sql(
                f"EXPLAIN QUERY PLAN {pool}", (*["?"] * pool.count("?"),)))
        event.remove(engine, "before_cursor_execute", listen)
    with closing(sqlite3.connect(path)) as conn:
        columns = {row[1] for row in conn.execute('PRAGMA table_info("bank_questions")')}
        index = [row[2] for row in conn.execute('PRAGMA index_info("ix_bank_questions_pool")')]
        assert conn.execute("SELECT needs_review FROM bank_questions").fetchall() == [("",)]
    assert set(SOLUTION_COLUMNS) <= columns and index == list(database.POOL_INDEX_COLUMNS)
    assert "USING COVERING INDEX ix_bank_questions_pool" in plan, plan
