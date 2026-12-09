"""Question bank: NEET / AIPMT past-paper MCQs from ExamGOAL "PYQ PDF" files, for mock tests.

ingest() stores one paper: qbank_parse reads the PDF layout (no AI), qbank_parse.render draws
each question as a PNG, qbank_tag tags it with Claude (subject, chapter, topic, verbatim text with
LaTeX maths, format, difficulty, a worked solution checked against the printed answer) and the
result becomes one BankPaper row plus one BankQuestion row per question, which names the columns
Claude wrote (ai_generated, ai_model). The checks that cost nothing (same file, same paper) run before any model call.
mock_test() draws a random test with the real exam's question count per section (PATTERNS), or
any counts per section for a practice test. It only reads the database: no AI, no PDF work.

Run from backend/:
    .venv/Scripts/python.exe question_bank.py ingest PATH... [--jobs N] [--source-url URL] [--replace] [--include-hindi]
    .venv/Scripts/python.exe question_bank.py mock [--pattern neet|neet-200|aipmt-mains] [--blueprint "Physics=20"]
        [--chapters NAME...] [--difficulties easy,medium] [--seed N] [--out FILE]
    .venv/Scripts/python.exe question_bank.py review-list [--out FILE.csv]
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import shutil
import string
import sys
import tempfile
import threading
import unicodedata
import weakref
from collections import OrderedDict
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import nullcontext
from copy import deepcopy
from pathlib import Path
from typing import Any

from sqlalchemy import String, and_, case, cast, delete, event, func, or_, select
from sqlalchemy.orm import Session, joinedload

import analytics
import hashing
import provenance
import qbank_parse
import qbank_tag
from ai_schemas import ModelUsage
from config import get_settings
from database import BankPaper, BankQuestion, SessionLocal, init_db

BANK_DIR = "question_bank"  # under settings.artifact_dir
LANGUAGE_CODES = {"English": "en", "Hindi": "hi"}
EMPTY_HASH = hashing.sha256_bytes(b"")  # nothing readable to compare (e.g. an untagged all-maths question)
# ponytail: the ExamGOAL A4 page (PDF points) that qbank_parse's fixed template geometry assumes;
# read doc[page].rect in ingest if a paper of another size ever parses.
PAGE_SIZE = (594.96, 841.92)

# NEET Biology chapters by the section the paper prints them in: every syllabus chapter (analytics
# NEET matrix) and every NCERT chapter dropped from it (qbank_tag.NCERT_DROPPED).
BIOLOGY_SECTIONS: dict[str, str] = {
    **dict.fromkeys((
        "The Living World", "Biological Classification", "Plant Kingdom", "Morphology of Flowering Plants",
        "Anatomy of Flowering Plants", "Cell: The Unit of Life", "Cell Cycle and Cell Division",
        "Photosynthesis in Higher Plants", "Respiration in Plants", "Plant Growth and Development",
        "Sexual Reproduction in Flowering Plants", "Principles of Inheritance and Variation",
        "Molecular Basis of Inheritance", "Microbes in Human Welfare", "Organisms and Populations", "Ecosystem",
        "Biodiversity and Conservation", "Transport in Plants", "Mineral Nutrition", "Reproduction in Organisms",
        "Environmental Issues",
        "Strategies for Enhancement in Food Production",  # mostly plant breeding, tissue culture and SCP
    ), "Botany"),
    **dict.fromkeys((
        "Animal Kingdom", "Structural Organisation in Animals", "Biomolecules", "Digestion and Absorption",
        "Breathing and Exchange of Gases", "Body Fluids and Circulation", "Excretory Products and their Elimination",
        "Locomotion and Movement", "Neural Control and Coordination", "Chemical Coordination and Integration",
        "Human Reproduction", "Reproductive Health", "Evolution", "Human Health and Disease",
        "Biotechnology: Principles and Processes", "Biotechnology and its Applications",
    ), "Zoology"),
}
# Questions per section in the real exams.
PATTERNS: dict[str, dict[str, int]] = {
    "neet": {"Physics": 45, "Chemistry": 45, "Botany": 45, "Zoology": 45},  # NEET 2025 onward and 2013-2020: 180
    # NEET 2021-2024 (Section B: answer 10 of 15 per subject) and AIPMT prelims 1998-2012: 200
    "neet-200": {"Physics": 50, "Chemistry": 50, "Botany": 50, "Zoology": 50},
    "aipmt-mains": {"Physics": 30, "Chemistry": 30, "Botany": 30, "Zoology": 30},  # AIPMT mains 2010-2012: 120
}
# Columns of a tagged question that Claude writes (BankQuestion.ai_generated); answers, flags, page and
# paper come from the printed paper.
AI_FIELDS = (
    "question_text", "options", "chapter", "topic", "question_format", "difficulty", "solution", "solution_note",
)
# Blueprint key -> stored sections. "Biology" also takes Biology questions whose chapter is not split.
SECTION_KEYS: dict[str, tuple[str, ...]] = {
    "Physics": ("Physics",), "Chemistry": ("Chemistry",), "Botany": ("Botany",), "Zoology": ("Zoology",),
    "Biology": ("Botany", "Zoology", "Biology"),
}


# Every database write of an ingest (model usage, then the paper) holds it, so the CLI's --jobs threads
# never wait on each other's SQLite write lock (the busy timeout ran out under --jobs 4) and never
# replace a paper from a stale read. ponytail: per process; a second ingest process at the same time
# can still race (the (slug, language) key stops a double insert). Upgrade path: claim
# (slug, language) in the database before tagging.
_WRITE_LOCK = threading.Lock()

_MOCK_LOCK = threading.RLock()
_MOCK_CACHES: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()
_POOL_CACHE_SIZE = 128
_PAYLOAD_CACHE_SIZE = 16384


class _MockCache:
    def __init__(self, stamp: tuple):
        self.stamp = stamp
        self.pools: OrderedDict = OrderedDict()
        self.payloads: OrderedDict = OrderedDict()


@event.listens_for(Session, "before_flush")
def _bank_flush(db: Session, *_: Any) -> None:
    if any(isinstance(row, (BankPaper, BankQuestion)) for row in (*db.new, *db.dirty, *db.deleted)):
        db.info["bank_changed"] = True


@event.listens_for(Session, "do_orm_execute")
def _bank_bulk_write(state: Any) -> None:
    if (state.is_insert or state.is_update or state.is_delete) and getattr(
        getattr(state.statement, "table", None), "name", None
    ) in ("bank_papers", "bank_questions"):
        state.session.info["bank_changed"] = True


@event.listens_for(Session, "after_commit")
def _bank_commit(db: Session) -> None:
    if db.info.pop("bank_changed", False):
        with _MOCK_LOCK:
            _MOCK_CACHES.pop(db.get_bind(), None)


@event.listens_for(Session, "after_rollback")
def _bank_rollback(db: Session) -> None:
    db.info.pop("bank_changed", None)


def _mock_cache(db: Session) -> _MockCache:
    stamp = tuple(db.execute(select(func.count(BankPaper.id), func.max(BankPaper.created_at))).one())
    if db.info.get("bank_changed"):
        return _MockCache(stamp)
    bind = db.get_bind()
    cache = _MOCK_CACHES.get(bind)
    if cache is None or cache.stamp != stamp:
        cache = _MockCache(stamp)
        _MOCK_CACHES[bind] = cache
    return cache


class NotEnoughQuestions(ValueError):
    """Some blueprint keys' pools are smaller than their counts (the message names key, need and have)."""


def question_id(slug: str, language: str, number: int) -> str:
    """Public id that survives re-ingest: 'neet-2018-q042', or 'neet-2018-hi-q042' for Hindi."""
    code = "" if language == "English" else f"-{LANGUAGE_CODES.get(language, language.lower())}"
    return f"{slug}{code}-q{number:03d}"


def section_of(subject: str, chapter: str) -> str:
    """Physics, Chemistry, Botany or Zoology; Biology when the chapter is not in BIOLOGY_SECTIONS."""
    return BIOLOGY_SECTIONS.get(chapter, "Biology") if subject == "Biology" else subject


def _review_reason(row: BankQuestion, syllabus: dict[str, list[str]]) -> str:
    """Structural review reasons from the fields that will be stored for a question."""
    reasons: list[str] = []
    if row.section == "Biology":
        reasons.append("Biology section is unresolved")
    subject = "Biology" if row.section in ("Botany", "Zoology", "Biology") else row.subject
    owners = [
        name for name in sorted(syllabus)
        if row.chapter in syllabus[name] or row.chapter in qbank_tag.NCERT_DROPPED.get(name, [])
        or (name == "Biology" and row.chapter in BIOLOGY_SECTIONS)
    ]
    if owners and subject not in owners:
        reasons.append(f"Chapter belongs to {' or '.join(owners)}")
    elif not row.out_of_syllabus and row.chapter not in syllabus.get(subject, []):
        reasons.append("Chapter is not in the subject syllabus")
    uncovered = [
        letter for letter, text in zip("ABCD", row.options)
        if not text.strip() and letter not in (row.figure_slots or [])
    ]
    if uncovered:
        reasons.append(f"Empty options without figures: {', '.join(uncovered)}")
    return "; ".join(reasons)


def _ai_generated(tag: qbank_tag.Tagged, printed_subject: str | None, section: str) -> list[str]:
    """The columns Claude produced for a tagged question: the solution fields when written, and the
    section when it follows from Claude's chapter (Botany / Zoology) or subject (none printed)."""
    fields = [name for name in AI_FIELDS if name not in ("solution", "solution_note") or getattr(tag, name)]
    if not printed_subject:
        return [*fields, "subject", "section"]
    return [*fields, "section"] if section in ("Botany", "Zoology") else fields


def _normalise(text: str) -> str:
    return "".join(ch for ch in text.casefold() if not ch.isspace() and ch not in "$`?"
                   and not unicodedata.category(ch).startswith("C"))


def content_hash(text: str, options: list[str], *, figures: Iterable[tuple[str, bytes]] = ()) -> str:
    """SHA-256 of separate normalised fields and figure slots/digests; option order is ignored."""
    stem, choices = _normalise(text), sorted(map(_normalise, options))
    diagrams = [(slot, hashing.sha256_bytes(png)) for slot, png in figures]
    if not stem and not any(choices) and not diagrams:
        return EMPTY_HASH
    return hashing.sha256_bytes(json.dumps([stem, choices, diagrams], ensure_ascii=False,
                                          separators=(",", ":")).encode("utf-8"))


def _delete_paper(db: Session, paper: BankPaper) -> Path | None:
    """Delete a paper and its questions; return its PNG folder, for the caller to remove once the
    replacement is committed. Rows of other papers that were duplicates of one of its questions
    are re-linked: the earliest of them becomes the original."""
    image = db.scalar(select(BankQuestion.image_path).where(BankQuestion.paper_id == paper.id).limit(1))
    ids = select(BankQuestion.id).where(BankQuestion.paper_id == paper.id)
    orphans = db.scalars(
        select(BankQuestion)
        .where(BankQuestion.duplicate_of.in_(ids), BankQuestion.paper_id != paper.id)
        .order_by(BankQuestion.id)
    ).all()
    originals: dict[str, int] = {}
    for row in orphans:
        row.duplicate_of = originals.get(row.content_hash)
        originals.setdefault(row.content_hash, row.id)
    db.flush()
    db.execute(delete(BankQuestion).where(BankQuestion.paper_id == paper.id))
    db.delete(paper)
    db.flush()
    return get_settings().artifact_dir / Path(image).parent if image else None


def ingest(
    db: Session,
    data: bytes,
    *,
    filename: str,
    source_url: str | None = None,
    replace: bool = False,
    include_hindi: bool = False,
) -> dict[str, Any]:
    """Add one ExamGOAL past paper to the bank. Returns a report: status is added, duplicate_file,
    duplicate_paper, skipped_language or unsupported. replace=True re-ingests a paper already in
    the bank (same qids). Model usage is committed as soon as tagging ends, even when it fails;
    the paper is committed at the end. The PNGs go to a new folder, written before the paper's
    write transaction, so nothing a stored row points at changes until the rows are committed (the
    old folder is removed after that, a failed ingest's new one at once), and a re-ingested paper
    gets new image URLs. Subject and section follow the printed subject (Biology split into Botany
    and Zoology by Claude's chapter); Claude's subject is used only when the paper prints none."""
    report: dict[str, Any] = {
        "status": "added", "file": filename, "slug": None, "language": None, "questions": 0,
        "answered": 0, "duplicates": 0, "with_figures": 0, "tagged": 0, "warnings": [],
    }
    sha = hashing.sha256_bytes(data)
    same_file = db.scalar(select(BankPaper).where(BankPaper.file_sha256 == sha))
    if same_file is not None and not replace:
        return {**report, "status": "duplicate_file", "slug": same_file.slug, "language": same_file.language}
    try:
        paper = qbank_parse.parse(data)
    except qbank_parse.UnsupportedLayout as exc:
        return {**report, "status": "unsupported", "warnings": [str(exc)]}
    report.update(slug=paper.slug, language=paper.language)
    if paper.language != "English" and not (include_hindi and paper.language == "Hindi"):
        return {**report, "status": "skipped_language"}
    same_paper = select(BankPaper).where(or_(
        BankPaper.file_sha256 == sha, and_(BankPaper.slug == paper.slug, BankPaper.language == paper.language),
    ))
    if db.scalars(same_paper).first() is not None and not replace:
        return {**report, "status": "duplicate_paper"}

    rendered = qbank_parse.render(data, paper.questions)
    usages: list[ModelUsage] = []
    try:
        tags, tag_warnings = qbank_tag.tag_questions(
            [
                qbank_tag.TagInput(
                    number=q.number, subject_hint=q.subject, text=q.text, options=q.options,
                    image=rendered[q.number].image, has_figure=bool(q.figure_rects), out_of_syllabus=q.out_of_syllabus,
                    key=paper.answer_key.get(q.number, []),
                )
                for q in paper.questions
            ],
            on_usage=usages.append,
        )
    finally:  # every paid call is kept, whatever fails next
        with _WRITE_LOCK:
            for usage in usages:
                provenance.record_invocation(db, usage=usage, submission=None)
            db.commit()

    artifact_dir = get_settings().artifact_dir
    bank_dir = artifact_dir / BANK_DIR
    bank_dir.mkdir(parents=True, exist_ok=True)
    warnings = [*paper.warnings, *tag_warnings]
    new_dir = Path(tempfile.mkdtemp(prefix=f"{paper.slug}-{LANGUAGE_CODES[paper.language]}-", dir=bank_dir))
    folder = f"{BANK_DIR}/{new_dir.name}"
    try:
        figure_paths: dict[int, list[str]] = {}
        for q in paper.questions:  # before the write transaction, which stays short
            image = rendered[q.number]
            stem = f"{folder}/q{q.number:03d}"
            figure_paths[q.number] = [f"{stem}-fig{i}.png" for i in range(1, len(image.figures) + 1)]
            for path, png in [(f"{stem}.png", image.image), *zip(figure_paths[q.number], image.figures)]:
                (artifact_dir / path).write_bytes(png)
        with _WRITE_LOCK:
            old = db.scalars(same_paper).all()  # again: another thread may have stored this paper meanwhile
            if old and not replace:
                shutil.rmtree(new_dir, ignore_errors=True)
                return {**report, "status": "duplicate_paper"}
            stale = [_delete_paper(db, row) for row in old]
            bank_paper = BankPaper(
                slug=paper.slug, language=paper.language, title=paper.title, exam=paper.exam, year=paper.year,
                held_on=paper.held_on, file_sha256=sha, source_name=filename, source_url=source_url,
                question_count=len(paper.questions),
            )
            db.add(bank_paper)
            db.flush()
            rows: list[BankQuestion] = []
            for q in paper.questions:
                stem = f"{folder}/q{q.number:03d}"
                tag = tags.get(q.number)
                if tag is None:  # kept with the text-layer text so the paper stays complete; --replace tags it
                    warnings.append(f"Q{q.number}: not tagged - stored with the text-layer text.")
                    tag = qbank_tag.Tagged(
                        number=q.number, subject=q.subject or "", chapter="", topic="", question_text=q.text,
                        options=q.options, question_format="", difficulty=None,  # type: ignore[arg-type]
                    )
                subject = q.subject or tag.subject  # as printed; Claude's only when the paper prints none
                section = section_of(subject, tag.chapter)
                rows.append(BankQuestion(
                    paper_id=bank_paper.id, number=q.number, qid=question_id(paper.slug, paper.language, q.number),
                    subject=subject, section=section, chapter=tag.chapter,
                    topic=tag.topic, question_format=tag.question_format, difficulty=tag.difficulty,
                    out_of_syllabus=q.out_of_syllabus, question_text=tag.question_text, options=tag.options,
                    answer=paper.answer_key.get(q.number, []), bonus=q.number in paper.bonus,
                    answer_type="multiple" if "More than One" in q.kind else "single",
                    solution=tag.solution, solution_note=tag.solution_note,
                    ai_generated=_ai_generated(tag, q.subject, section) if q.number in tags else [],
                    ai_model=tag.model or None,
                    has_figure=bool(q.figure_rects), image_path=f"{stem}.png", figure_paths=figure_paths[q.number],
                    figure_slots=q.figure_slots,
                    page=q.page + 1, bbox=[round(v / PAGE_SIZE[i % 2], 4) for i, v in enumerate(q.rect)],
                    source_text="\n".join(
                        [q.text, *(f"({k}) {o}" for k, o in zip(string.ascii_uppercase, q.options))]
                    ),
                    content_hash=content_hash(tag.question_text, tag.options, figures=[
                        (q.figure_slots[i] if i < len(q.figure_slots) else "stem", png)
                        for i, png in enumerate(rendered[q.number].figures)
                    ]),
                ))
            syllabus = (analytics.load_matrix("NEET") or {}).get("syllabus", {})
            for row in rows:
                row.needs_review = _review_reason(row, syllabus)
            db.add_all(rows)
            db.flush()
            for row in rows:  # duplicate_of = the earliest original with the same content (any paper)
                if row.content_hash == EMPTY_HASH:
                    continue
                first = db.scalar(
                    select(BankQuestion.id)
                    .where(BankQuestion.content_hash == row.content_hash, BankQuestion.duplicate_of.is_(None))
                    .order_by(BankQuestion.id)
                    .limit(1)
                )
                if first != row.id:
                    row.duplicate_of = first
            bank_paper.warnings = warnings
            db.commit()
    except BaseException:
        db.rollback()
        shutil.rmtree(new_dir, ignore_errors=True)
        raise
    for old_dir in stale:
        if old_dir is not None:
            shutil.rmtree(old_dir, ignore_errors=True)
    report.update(
        questions=len(rows),
        answered=sum(bool(r.answer) for r in rows),
        duplicates=sum(r.duplicate_of is not None for r in rows),
        with_figures=sum(r.has_figure for r in rows),
        tagged=sum(q.number in tags for q in paper.questions),
        warnings=warnings,
    )
    return report


def mock_test(
    db: Session,
    *,
    pattern: str = "neet",
    blueprint: dict[str, int] | None = None,
    seed: int | None = None,
    years: tuple[int, int] | None = None,
    chapters: list[str] | None = None,
    difficulties: list[str] | None = None,
    exclude_qids: Iterable[str] = (),
    include_out_of_syllabus: bool = False,
    include_flagged: bool = False,
    serialize: Callable[[BankQuestion], Any] | None = None,
) -> list[Any]:
    """A random test in blueprint order: for each key, that many distinct questions drawn uniformly
    from the answered, non-bonus English questions, one copy per question (a question repeated in
    several papers counts once, as its first copy that passes the filters; excluding a qid also
    excludes its copies). Questions with a structural review reason or a solution note are left
    out unless include_flagged. The counts are
    PATTERNS[pattern] unless a blueprint is given (a practice test, e.g. {"Physics": 20}); keys are
    sections, or "Biology" for Botany and Zoology together. Uniform sampling over the past-paper
    pool already mirrors the historical chapter weighting. years is an inclusive range. ValueError
    for an unknown pattern, key or count, or reversed years; NotEnoughQuestions (a ValueError)
    naming every key whose pool is too small. Two queries: (id, section, content hash) of the whole
    pool, then the chosen rows with their papers. A concurrent replacement that removes chosen
    rows triggers a fresh draw, with at most three attempts. With serialize, cache detached
    payloads and canonical pools per database, checking the paper version on each request.
    Commits to bank rows invalidate the cache; returned payloads are independent copies."""
    if pattern not in PATTERNS:
        raise ValueError(f"unknown pattern '{pattern}' (use {', '.join(PATTERNS)})")
    counts = PATTERNS[pattern] if blueprint is None else blueprint
    if not counts:
        raise ValueError("the blueprint names no section")
    for key, need in counts.items():
        if key not in SECTION_KEYS:
            raise ValueError(f"unknown section '{key}' (use {', '.join(SECTION_KEYS)})")
        if not isinstance(need, int) or need < 1:
            raise ValueError(f"{key}: the count must be a whole number of at least 1, got {need!r}")
    sections = [section for key in counts for section in SECTION_KEYS[key]]
    if len(sections) != len(set(sections)):
        raise ValueError("Biology already includes Botany and Zoology: use one or the other")
    if years and years[0] > years[1]:
        raise ValueError(f"years must be (from, to) with from <= to, got {tuple(years)}")
    query = (
        select(BankQuestion.id, BankQuestion.section, BankQuestion.content_hash)
        .join(BankQuestion.paper)
        # ponytail: English papers only, so a translated paper never repeats a question in one test.
        # Upgrade path: a language argument when Hindi mock tests are wanted.
        .where(
            BankQuestion.section.in_(sections), BankQuestion.bonus.is_(False),
            func.json_array_length(BankQuestion.answer) > 0, BankPaper.language == "English",
        )
        .order_by(BankQuestion.id)
    )
    if not include_out_of_syllabus:
        query = query.where(BankQuestion.out_of_syllabus.is_(False))
    if not include_flagged:
        query = query.where(
            func.coalesce(BankQuestion.solution_note, "") == "",
            func.coalesce(BankQuestion.needs_review, "") == "",
        )
    if years:
        query = query.where(BankPaper.year.between(*years))
    if chapters:
        chapter_rows = BankQuestion.__table__.alias("chapter_sections")
        query = query.where(or_(*[and_(
            BankQuestion.section.in_(SECTION_KEYS[key]),
            or_(BankQuestion.chapter.in_(chapters), ~select(chapter_rows.c.id).where(
                chapter_rows.c.section.in_(SECTION_KEYS[key]), chapter_rows.c.chapter.in_(chapters)).exists()),
        ) for key in counts]))
    if difficulties:
        query = query.where(BankQuestion.difficulty.in_(difficulties))
    excluded = list(exclude_qids)
    if excluded:
        seen = select(BankQuestion.content_hash).where(
            BankQuestion.qid.in_(excluded), BankQuestion.content_hash != EMPTY_HASH
        )
        query = query.where(BankQuestion.qid.not_in(excluded), BankQuestion.content_hash.not_in(seen))
    pool_key = (tuple(sorted(sections)), tuple(sorted(counts)), tuple(years) if years else None, tuple(sorted(set(chapters or ()))),
                tuple(sorted(set(difficulties or ()))), tuple(sorted(set(excluded))),
                include_out_of_syllabus, include_flagged)
    with _MOCK_LOCK if serialize else nullcontext():
        cache = _mock_cache(db) if serialize else None
        for _ in range(3):
            pools = cache.pools.get(pool_key) if cache else None
            if pools is None:
                pools = {section: [] for section in sections}
                hashes: set[str] = set()
                for row_id, section, digest in db.execute(query):
                    if digest == EMPTY_HASH or digest not in hashes:  # the first copy that passes the filters
                        hashes.add(digest)
                        pools[section].append(row_id)
            by_key = {key: [row_id for section in SECTION_KEYS[key] for row_id in pools[section]] for key in counts}
            if short := [
                f"{key}: need {need} questions, have {len(by_key[key])}"
                for key, need in counts.items() if len(by_key[key]) < need
            ]:
                raise NotEnoughQuestions("; ".join(short))
            rng = random.Random(seed)
            picked = [row_id for key, need in counts.items() for row_id in rng.sample(by_key[key], need)]
            missing = [row_id for row_id in picked if cache is None or (serialize, row_id) not in cache.payloads]
            rows = {
                row.id: row for row in db.scalars(
                    select(BankQuestion).options(joinedload(BankQuestion.paper)).where(BankQuestion.id.in_(missing))
                )
            } if missing else {}
            if len(rows) == len(missing):
                if cache is None:
                    return [rows[row_id] for row_id in picked]
                cache.pools[pool_key] = pools
                cache.pools.move_to_end(pool_key)
                if len(cache.pools) > _POOL_CACHE_SIZE:
                    cache.pools.popitem(last=False)
                for row_id, row in rows.items():
                    cache.payloads[serialize, row_id] = serialize(row)
                result = []
                for row_id in picked:
                    cache.payloads.move_to_end((serialize, row_id))
                    result.append(deepcopy(cache.payloads[serialize, row_id]))
                while len(cache.payloads) > _PAYLOAD_CACHE_SIZE:
                    cache.payloads.popitem(last=False)
                return result
            if cache:
                cache.pools.pop(pool_key, None)
                cache.payloads.clear()
    raise NotEnoughQuestions("The question bank changed while drawing the test; try again")


def chapters(db: Session, *, include_out_of_syllabus: bool = False) -> list[dict[str, Any]]:
    """[{section, chapter, count}] by section and chapter: how many distinct questions mock_test could
    draw for each chapter with no other filter (answered, non-bonus, English, not flagged; out of the
    syllabus only with include_out_of_syllabus). A question repeated in several papers counts once."""
    distinct = func.count(func.distinct(
        case((BankQuestion.content_hash == EMPTY_HASH, cast(BankQuestion.id, String)), else_=BankQuestion.content_hash)
    ))
    query = (
        select(BankQuestion.section, BankQuestion.chapter, distinct)
        .join(BankQuestion.paper)
        .where(
            BankQuestion.bonus.is_(False), func.json_array_length(BankQuestion.answer) > 0,
            BankPaper.language == "English", BankQuestion.chapter != "",
            func.coalesce(BankQuestion.solution_note, "") == "", func.coalesce(BankQuestion.needs_review, "") == "",
        )
        .group_by(BankQuestion.section, BankQuestion.chapter)
        .order_by(BankQuestion.section, BankQuestion.chapter)
    )
    if not include_out_of_syllabus:
        query = query.where(BankQuestion.out_of_syllabus.is_(False))
    return [{"section": section, "chapter": chapter, "count": count} for section, chapter, count in db.execute(query)]


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #
def _pdfs(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for name in paths:
        path = Path(name)
        files += sorted(path.rglob("*.pdf")) if path.is_dir() else [path]
    return files


def _report_line(report: dict[str, Any]) -> str:
    name = f"{report['slug']} ({report['language']})" if report["slug"] else report["file"]
    if report["status"] != "added":
        return f"{report['status']} {name} [{report['file']}]"
    return (
        f"added {name}: {report['questions']} questions, {report['answered']} answered, "
        f"{report['with_figures']} with figures, {report['duplicates']} duplicates"
    )


def _ingest_same_bytes(paths: list[Path], args: argparse.Namespace) -> list[tuple[Path, dict[str, Any] | Exception]]:
    """Ingest files with identical bytes one after another on this thread's own session, so the
    first is added and the rest are duplicate_file (no race, no second tagging bill; with
    --replace only the first replaces the stored paper)."""
    results: list[tuple[Path, dict[str, Any] | Exception]] = []
    with SessionLocal() as db:
        for index, path in enumerate(paths):
            try:
                results.append((path, ingest(
                    db, path.read_bytes(), filename=path.name, source_url=args.source_url,
                    replace=args.replace and index == 0, include_hindi=args.include_hindi,
                )))
            except Exception as exc:  # one bad file does not stop the batch
                db.rollback()
                results.append((path, exc))
    return results


def _ingest_cli(args: argparse.Namespace) -> int:
    files = _pdfs(args.paths)
    same_bytes: dict[str, list[Path]] = {}
    for path in files:  # a missing file goes alone and is reported as failed
        same_bytes.setdefault(hashing.sha256_file(path) if path.is_file() else str(path), []).append(path)
    added = questions = failed = 0
    # ponytail: two different files of one paper in one batch are both tagged; the one stored second
    # is duplicate_paper (with --replace it replaces the first). Upgrade path: claim each parsed
    # (slug, language) in a shared set before tagging.
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        futures = [pool.submit(_ingest_same_bytes, group, args) for group in same_bytes.values()]
        for future in as_completed(futures):  # printed here, on one thread, so output lines stay whole
            for path, report in future.result():
                if isinstance(report, Exception):
                    failed += 1
                    print(f"failed {path.name}: {report}")
                    continue
                print("\n".join([_report_line(report), *(f"  warning: {w}" for w in report["warnings"])]))
                if report["status"] == "added":
                    added += 1
                    questions += report["questions"]
    print(f"total: {len(files)} file(s), {added} added, {questions} questions" + (f", {failed} failed" if failed else ""))
    return 1 if failed else 0


def blueprint_arg(text: str) -> dict[str, int]:
    """'Physics=10,Biology=20' -> {'Physics': 10, 'Biology': 20}."""
    return {name.strip(): int(count) for name, count in (part.split("=", 1) for part in text.split(","))}


def _mock_cli(db: Session, args: argparse.Namespace) -> int:
    seed = args.seed if args.seed is not None else random.randrange(2**31)  # in the output, so a draw can be repeated
    try:
        questions = mock_test(
            db, pattern=args.pattern, blueprint=args.blueprint, seed=seed,
            chapters=args.chapters, difficulties=args.difficulties,
        )
    except ValueError as exc:
        print(f"Cannot build the mock test: {exc}", file=sys.stderr)
        return 1
    payload = {
        "pattern": args.pattern,
        "blueprint": args.blueprint or PATTERNS[args.pattern],
        "seed": seed,
        "questions": [
            {
                "id": q.id, "qid": q.qid, "paper": q.paper.slug, "number": q.number, "subject": q.subject,
                "section": q.section, "chapter": q.chapter, "topic": q.topic, "difficulty": q.difficulty,
                "question_format": q.question_format, "question_text": q.question_text, "options": q.options,
                "answer": q.answer, "image_path": q.image_path, "figure_paths": q.figure_paths,
            }
            for q in questions
        ],
    }
    text = json.dumps(payload, indent=2)
    if args.out:
        args.out.write_text(text + "\n", encoding="utf-8")
        print(f"wrote {len(questions)} questions to {args.out}")
    else:
        print(text)
    return 0


def _review_cli(db: Session, args: argparse.Namespace) -> int:
    columns = ("qid", "paper", "number", "section", "chapter", "needs_review", "solution_note")
    query = (
        select(
            BankQuestion.qid, BankPaper.slug, BankQuestion.number, BankQuestion.section,
            BankQuestion.chapter, BankQuestion.needs_review, BankQuestion.solution_note,
        )
        .join(BankQuestion.paper)
        .where(or_(
            func.coalesce(BankQuestion.needs_review, "") != "",
            func.coalesce(BankQuestion.solution_note, "") != "",
        ))
        .order_by(BankQuestion.qid)
    )

    def write_csv(handle: Any) -> None:
        writer = csv.writer(handle)
        writer.writerow(columns)
        writer.writerows(db.execute(query))

    if args.out:
        with args.out.open("w", encoding="utf-8", newline="") as handle:
            write_csv(handle)
    else:
        write_csv(sys.stdout)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="NEET / AIPMT past-paper question bank.")
    commands = parser.add_subparsers(dest="command", required=True)
    ingest_cmd = commands.add_parser("ingest", help="add ExamGOAL PYQ PDFs (files, or folders walked for *.pdf)")
    ingest_cmd.add_argument("paths", nargs="+")
    ingest_cmd.add_argument("--jobs", type=int, default=3, help="papers ingested at the same time (default 3)")
    ingest_cmd.add_argument("--source-url", help="where the files came from (stored on each paper)")
    ingest_cmd.add_argument("--replace", action="store_true", help="re-ingest papers already in the bank")
    ingest_cmd.add_argument("--include-hindi", action="store_true", help="also store Hindi-language papers")
    mock_cmd = commands.add_parser("mock", help="draw a random mock test as JSON")
    mock_cmd.add_argument(
        "--pattern", choices=list(PATTERNS), default="neet",
        help="real exam size: neet 45 per section (180), neet-200 50 per section, aipmt-mains 30 per section",
    )
    mock_cmd.add_argument(
        "--blueprint", type=blueprint_arg,
        help='questions per section instead of a pattern, e.g. "Physics=20" or "Physics=10,Biology=20"',
    )
    mock_cmd.add_argument("--chapters", nargs="+", metavar="NAME", help="only these chapters (quote each name)")
    mock_cmd.add_argument("--difficulties", type=lambda text: text.split(","), help="e.g. easy,medium")
    mock_cmd.add_argument("--seed", type=int)
    mock_cmd.add_argument("--out", type=Path, help="write the JSON here instead of printing it")
    review_cmd = commands.add_parser("review-list", help="list questions needing review as CSV")
    review_cmd.add_argument("--out", type=Path, help="write the CSV here instead of printing it")
    args = parser.parse_args(argv)
    init_db()
    if args.command == "ingest":
        return _ingest_cli(args)
    with SessionLocal() as db:
        if args.command == "review-list":
            return _review_cli(db, args)
        return _mock_cli(db, args)


if __name__ == "__main__":
    raise SystemExit(main())
