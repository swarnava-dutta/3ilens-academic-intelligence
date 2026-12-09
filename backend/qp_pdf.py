"""Printable question papers and answer keys for saved tests (A4 PDFs, PyMuPDF only, no AI).

paper_pdf(): a cover (title, code, length, marking, name and roll number boxes, instructions), the
questions in test order under section headings, then an answer sheet. Each question is its stored
PNG (artifact_dir / image_path) scaled to the content width, with the source paper's own header row
("Q42. MCQ (Single Correct Answer)") cut off and the test's number 1..N printed beside it; a question
is never split across pages. The answer sheet is a numbered grid, one row of A-D bubbles per
question, which the tick reader (mcq_marks) reads from a scan or photo of the page.

key_pdf(): the answer key as "12. B" lines in columns under section headings ("12. A or C" for two
accepted options, "12. Bonus" for a dropped question). answer_keys.parse_text reads it from the text
layer, so the upload flow's key-only path (routers/analytics_routes._key_only_draft) turns the file
into an all-MCQ +4 / -1 rubric with no AI call.

code: an optional paper code printed on every page ("Code 17"). Printed on the paper and the key, it
lets paper_match hold an answer sheet from another test: a letter with up to 2 digits or a number of
up to 3 digits (paper_match._CODE_TOKEN), e.g. the test id while it is below 1000.
"""
from __future__ import annotations

from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image

from config import get_settings
from reports import _fit_text, _latin1

A4 = pymupdf.paper_rect("a4")
MARGIN = 40.0
WIDTH = A4.width - 2 * MARGIN
TOP = 58.0                       # first line under the running header
BOTTOM = A4.height - 46.0        # last line above the footer
NUMBER_GUTTER = 28.0             # question number column left of each question image
QUESTION_GAP = 16.0
LETTERS = "ABCD"
MARKS_CORRECT, MARKS_WRONG = 4, -1  # the key-only rubric's scheme (+4 / -1)

# The answer grid: rows of 5 with a gap between groups, ROWS per column, COLUMNS per page.
ROWS, COLUMNS, ROW_H, GROUP_GAP = 25, 4, 20.0, 8.0
GRID_TOP = 196.0                 # below the sheet's heading, name boxes and section ranges
BUBBLE_R, BUBBLE_STEP, BUBBLE_X0 = 6.5, 22.0, 40.0  # radius, centre spacing, first centre from the column edge

# Stored PNGs (150 dpi) start with the source paper's header row: ink from ~10 px for ~19 px, then
# >= 14 px of white before the question text (measured on 600 random PNGs). It is cut when found.
INK_LEVEL = 160
HEADER_SCAN_PX = 90
HEADER_MAX_PX = 40

DEFAULT_INSTRUCTIONS = (
    "Mark every answer on the answer sheet at the end of this paper: fill or tick one bubble per question.",
    "To change an answer, cross out the first mark clearly. A question left blank scores 0.",
    "Write your name and roll number on every page of the answer sheet.",
    "How to have this paper graded: mark one bubble per question on the answer sheet at the end. "
    "If this is your own practice test, open 3iLens, go to Tests, choose this test and press Upload answer sheet, "
    "then add a clear photo or scan of the answer sheet. It is graded against the stored key, which you see only "
    "in your report. If your institute gave you this paper, hand the answer sheet to your teacher.",
)

INK = (0.1, 0.1, 0.1)
MUTED = (0.4, 0.4, 0.4)
RULE = (0.6, 0.6, 0.6)


# --------------------------------------------------------------------------- #
# Pages
# --------------------------------------------------------------------------- #
class _Doc:
    """An A4 document with a running header (title, code) and "Page n of N" footer."""

    def __init__(self, title: str, code: str | None, version: str | None = None) -> None:
        self.doc = pymupdf.open()
        self.title = _latin1(" ".join(str(title or "").split()) or "Test")
        self.code = _latin1(f"Paper ID: Code {code}, version {version}" if version else f"Code {code}") if code else ""
        self.page: pymupdf.Page | None = None
        self.y = TOP

    def new_page(self) -> pymupdf.Page:
        self.page = self.doc.new_page(width=A4.width, height=A4.height)
        self.y = TOP
        return self.page

    def text(self, x: float, y: float, text: str, size: float = 10, bold: bool = False, color=INK) -> None:
        assert self.page is not None
        self.page.insert_text((x, y), _latin1(text), fontname="hebo" if bold else "helv", fontsize=size, color=color)

    def wrapped(self, text: str, size: float = 10, indent: float = 0.0) -> None:
        """Text wrapped to the content width at self.y; self.y moves below it."""
        assert self.page is not None
        rect = pymupdf.Rect(MARGIN + indent, self.y, A4.width - MARGIN, BOTTOM)
        left = self.page.insert_textbox(rect, _latin1(text), fontname="helv", fontsize=size, color=INK)
        self.y = rect.y1 - left if left >= 0 else BOTTOM

    def to_bytes(self) -> bytes:
        total = self.doc.page_count
        for index, page in enumerate(self.doc, start=1):
            code_w = pymupdf.get_text_length(self.code, fontname="hebo", fontsize=9) if self.code else 0.0
            size = _fit_text(self.title, "hebo", 9, WIDTH - code_w - 16)
            page.insert_text((MARGIN, 32), self.title, fontname="hebo", fontsize=size, color=INK)
            if self.code:
                page.insert_text((A4.width - MARGIN - code_w, 32), self.code, fontname="hebo", fontsize=9, color=INK)
            page.draw_line((MARGIN, 40), (A4.width - MARGIN, 40), color=RULE, width=0.6)
            footer = f"Page {index} of {total}"
            width = pymupdf.get_text_length(footer, fontname="helv", fontsize=8)
            page.insert_text(((A4.width - width) / 2, A4.height - 24), footer, fontname="helv", fontsize=8, color=MUTED)
        self.doc.set_metadata({"title": self.title, "creator": "3iLens"})
        data = self.doc.tobytes(garbage=1, deflate=True)
        self.doc.close()
        return data


def _sections(numbered: Iterable[tuple[int, str]]) -> list[tuple[str, int, int]]:
    """[(section, first number, last number)] for runs of the same section, in order."""
    runs: list[tuple[str, int, int]] = []
    for number, section in numbered:
        if runs and runs[-1][0] == section:
            runs[-1] = (section, runs[-1][1], number)
        else:
            runs.append((section, number, number))
    return runs


# --------------------------------------------------------------------------- #
# Question paper
# --------------------------------------------------------------------------- #
def question_image(path: Path) -> pymupdf.Pixmap:
    """A stored question PNG in grey (papers are printed in black and white; a third of the size)
    without its first ink row - the source paper's number and question type, which qbank_parse
    renders alone at the top - when that row is one text line followed by white space."""
    with Image.open(path) as image:
        grey = image.convert("L")
    w, h = grey.size
    band = grey.crop((0, 0, w, min(h, HEADER_SCAN_PX))).point(lambda v: 255 if v < INK_LEVEL else 0)
    rows = [bool(v) for v in band.getprojection()[1]]
    cut = 0
    if True in rows:
        start = rows.index(True)
        end = rows.index(False, start) if False in rows[start:] else len(rows)
        after = rows.index(True, end) if True in rows[end:] else None
        if after is not None and end - start <= HEADER_MAX_PX:
            cut = (end + after) // 2
    kept = grey.crop((0, cut, w, h)) if cut else grey
    return pymupdf.Pixmap(pymupdf.csGRAY, kept.width, kept.height, kept.tobytes(), 0)


def paper_pdf(
    title: str,
    questions: Sequence[Any],
    *,
    duration_min: int | None = None,
    instructions: str | Sequence[str] = (),
    code: str | None = None,
    version: str | None = None,
) -> bytes:
    """The printable paper: cover, questions (BankQuestion-like: .section, .image_path relative to
    artifact_dir) numbered 1..N in the given order, and the answer sheet. instructions are added to
    DEFAULT_INSTRUCTIONS."""
    if not questions:
        raise ValueError("a paper needs at least one question")
    root = get_settings().artifact_dir
    doc = _Doc(title, code, version)
    sections = _sections((n, q.section) for n, q in enumerate(questions, start=1))
    extra = [instructions] if isinstance(instructions, str) else list(instructions)
    _cover(doc, len(questions), sections, duration_min, [*DEFAULT_INSTRUCTIONS, *(i for i in extra if i.strip())])

    doc.new_page()
    section = None
    for number, q in enumerate(questions, start=1):
        image = question_image(root / q.image_path)
        width = WIDTH - NUMBER_GUTTER
        height = image.height * width / image.width
        heading = 26.0 if q.section != section else 0.0
        if height > BOTTOM - TOP - heading:  # taller than a page: shrink to fit
            width, height = width * (BOTTOM - TOP - heading) / height, BOTTOM - TOP - heading
        if doc.y + heading + height > BOTTOM:
            doc.new_page()
        if heading:
            section = q.section
            doc.text(MARGIN, doc.y + 12, section, size=13, bold=True)
            doc.page.draw_line((MARGIN, doc.y + 17), (A4.width - MARGIN, doc.y + 17), color=INK, width=0.8)
            doc.y += heading
        doc.text(MARGIN, doc.y + 12, f"{number}.", size=11, bold=True)
        doc.page.insert_image(
            pymupdf.Rect(MARGIN + NUMBER_GUTTER, doc.y, MARGIN + NUMBER_GUTTER + width, doc.y + height), pixmap=image
        )
        doc.y += height + QUESTION_GAP

    _answer_sheet(doc, len(questions), sections)
    return doc.to_bytes()


def _name_boxes(doc: _Doc) -> None:
    """Name and roll number boxes at doc.y."""
    y = doc.y
    doc.text(MARGIN, y + 10, "Name", size=9, color=MUTED)
    doc.page.draw_rect(pymupdf.Rect(MARGIN, y + 14, MARGIN + 320, y + 38), color=INK, width=0.8)
    doc.text(MARGIN + 340, y + 10, "Roll no.", size=9, color=MUTED)
    doc.page.draw_rect(pymupdf.Rect(MARGIN + 340, y + 14, A4.width - MARGIN, y + 38), color=INK, width=0.8)
    doc.y = y + 52


def _cover(doc: _Doc, total: int, sections: list[tuple[str, int, int]], duration_min: int | None,
           instructions: list[str]) -> None:
    doc.new_page()
    doc.y = 96
    doc.text(MARGIN, doc.y, doc.title, size=_fit_text(doc.title, "hebo", 20, WIDTH, minimum=12), bold=True)
    facts = [doc.code, f"{total} questions", f"{total * MARKS_CORRECT} marks"]
    if duration_min:
        facts.append(f"{duration_min} minutes")
    doc.text(MARGIN, doc.y + 24, "   |   ".join(f for f in facts if f), size=11, color=MUTED)
    doc.y += 48
    _name_boxes(doc)

    doc.text(MARGIN, doc.y + 10, "Sections", size=12, bold=True)
    doc.y += 18
    for name, first, last in sections:
        doc.text(MARGIN, doc.y + 10, name, size=10)
        doc.text(MARGIN + 160, doc.y + 10, f"Questions {first}-{last} ({last - first + 1})", size=10)
        doc.y += 16
    doc.y += 12
    doc.text(MARGIN, doc.y + 10, "Marking", size=12, bold=True)
    doc.y += 18
    doc.wrapped(
        f"+{MARKS_CORRECT} for a correct answer, {MARKS_WRONG} for a wrong answer or more than one bubble "
        "marked, 0 for a question left blank."
    )
    doc.y += 14
    doc.text(MARGIN, doc.y + 10, "Instructions", size=12, bold=True)
    doc.y += 18
    for index, line in enumerate(instructions, start=1):
        doc.text(MARGIN, doc.y + 10, f"{index}.", size=10)
        doc.wrapped(" ".join(line.split()), indent=16)
        doc.y += 4


def _answer_sheet(doc: _Doc, total: int, sections: list[tuple[str, int, int]]) -> None:
    """Answer sheet pages: heading, name and roll number boxes, the section ranges, then the grid
    from GRID_TOP (bubble_centres)."""
    legend = "   ".join(f"{name}: {first}-{last}" for name, first, last in sections)
    shape: pymupdf.Shape | None = None  # one Shape per page: a commit per bubble is quadratic in MuPDF
    page_index = -1
    for number, (index, bubbles) in bubble_centres(total).items():
        if index != page_index:
            _commit(shape)  # before new_page, which invalidates the earlier Page objects
            page_index = index
            doc.new_page()
            doc.text(MARGIN, doc.y + 14, "Answer sheet" + (" (continued)" if index else ""), size=16, bold=True)
            doc.y += 28
            _name_boxes(doc)
            doc.wrapped("Fill or tick one bubble per question. Cross out a mark to cancel it.  " + legend, size=9)
            shape = doc.page.new_shape()
        cx, cy = bubbles["A"]
        label = str(number)
        width = pymupdf.get_text_length(label, fontname="hebo", fontsize=10)
        shape.insert_text((cx - BUBBLE_X0 + 24 - width, cy + 3.5), label, fontname="hebo", fontsize=10, color=INK)
        for letter, (cx, cy) in bubbles.items():
            shape.draw_circle((cx, cy), BUBBLE_R)
            lw = pymupdf.get_text_length(letter, fontname="helv", fontsize=7)
            shape.insert_text((cx - lw / 2, cy + 2.5), letter, fontname="helv", fontsize=7, color=MUTED)
    _commit(shape)


def _commit(shape: pymupdf.Shape | None) -> None:
    if shape is not None:
        shape.finish(color=(0.25, 0.25, 0.25), width=0.9)
        shape.commit()


def bubble_centres(total: int) -> dict[int, tuple[int, dict[str, tuple[float, float]]]]:
    """{question: (answer-sheet page from 0, {letter: bubble centre (x, y) in PDF points})}: column-
    major, ROWS x COLUMNS per page, rows in groups of 5. Also places marks in tests and checks."""
    out: dict[int, tuple[int, dict[str, tuple[float, float]]]] = {}
    col_w = WIDTH / COLUMNS
    for number in range(1, total + 1):
        page, index = divmod(number - 1, ROWS * COLUMNS)
        column, row = divmod(index, ROWS)
        x0 = MARGIN + column * col_w
        cy = GRID_TOP + row * ROW_H + (row // 5) * GROUP_GAP + ROW_H / 2
        out[number] = (page, {letter: (x0 + BUBBLE_X0 + k * BUBBLE_STEP, cy) for k, letter in enumerate(LETTERS)})
    return out


# --------------------------------------------------------------------------- #
# Answer key
# --------------------------------------------------------------------------- #
KEY_ROWS, KEY_COLUMNS, KEY_LINE = 46, 4, 15.0  # 180 entries and 4 headings on one page


def key_pdf(title: str, entries: Sequence[tuple[int, Sequence[str], str]], *, code: str | None = None,
            version: str | None = None) -> bytes:
    """The answer key: (number, accepted letters, section) per question, as "12. B" lines in
    KEY_COLUMNS columns per page (column-major), a section heading where the section changes. Only
    the running header and footer print anything else, so nothing but the entries reads as a key."""
    if not entries:
        raise ValueError("a key needs at least one entry")
    lines: list[tuple[str, bool]] = []
    section = None
    for number, letters, name in entries:
        if name != section:
            section = name
            lines.append((name or "Questions", True))
        answer = " or ".join(str(letter).upper() for letter in letters) if letters else "Bonus"
        lines.append((f"{number}. {answer}", False))
    doc = _Doc(title, code, version)
    col_w = WIDTH / KEY_COLUMNS
    per_page = KEY_ROWS * KEY_COLUMNS
    for start in range(0, len(lines), per_page):
        doc.new_page()
        doc.text(MARGIN, doc.y + 14, "Answer key", size=16, bold=True)
        top = doc.y + 44
        for index, (text, heading) in enumerate(lines[start:start + per_page]):
            column, row = divmod(index, KEY_ROWS)
            doc.text(MARGIN + column * col_w, top + row * KEY_LINE, text, size=11 if heading else 10.5, bold=heading)
    return doc.to_bytes()
