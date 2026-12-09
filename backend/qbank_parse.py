"""Parse ExamGOAL "PYQ PDF" NEET/AIPMT past papers (pdf.questions.examgoal.com) without AI.

parse() reads the text layer with coordinates: cover facts, questions in subject sections, the
answer key at the end. The text layer drops maths drawn as vector art, so every question also
carries its page region (and, when it runs over a page break, the rest at the top of the next page);
render() turns those regions into PNGs with the page watermark removed.
"""
from __future__ import annotations

import re
import threading
from collections import Counter
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime

import pymupdf

Rect = tuple[float, float, float, float]  # PDF points x0, y0, x1, y1

SUBJECTS = ("Physics", "Chemistry", "Biology")
OUT_OF_SYLLABUS = "Out of syllabus"
# ponytail: fixed A4 template geometry (header above TOP, footer banner below BOTTOM, QR code and
# "Open solution" right of RIGHT), derive from the page if ExamGOAL changes its template.
LEFT, TOP, RIGHT, BOTTOM = 28.0, 60.0, 505.0, 765.0
ROW = 3.0  # lines whose tops are this close share a row
TILE_PLACEMENTS = 8  # an image placed this often on one page is the watermark, not a figure

_Line = tuple[float, float, float, float, str]

_PDF_LOCK = threading.Lock()


@contextmanager
def _pdf_stage():
    """PyMuPDF operations share one lock across parsing and rendering."""
    with _PDF_LOCK:
        yield


class UnsupportedLayout(ValueError):
    """The file is not an ExamGOAL NEET/AIPMT question paper."""


@dataclass
class ParsedQuestion:
    number: int
    subject: str | None
    out_of_syllabus: bool
    kind: str
    text: str
    options: list[str]
    page: int
    rect: Rect
    figure_rects: list[Rect]
    cont_rect: Rect | None = None  # rest of the question at the top of page + 1, when it runs over
    figure_pages: list[int] = field(default_factory=list)  # page of each figure_rects entry; empty = all on page
    figure_slots: list[str] = field(default_factory=list)  # "stem" or the option letter of each figure_rects entry


@dataclass
class ParsedPaper:
    title: str
    slug: str
    exam: str
    year: int
    held_on: str | None
    language: str
    questions: list[ParsedQuestion]
    answer_key: dict[int, list[str]]
    bonus: list[int]
    warnings: list[str]


@dataclass
class RenderedQuestion:
    image: bytes
    figures: list[bytes]


def _lines(page: pymupdf.Page) -> list[_Line]:
    out = []
    for block in page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]:
        for line in block.get("lines", ()):
            text = " ".join("".join(span["text"] for span in line["spans"]).split())
            if text:
                out.append((*line["bbox"], text))
    return out


def _reading_order(lines: list[_Line]) -> list[_Line]:
    rows: list[list[_Line]] = []
    for line in sorted(lines, key=lambda l: l[1]):
        if not rows or line[1] > rows[-1][0][1] + ROW:
            rows.append([])
        rows[-1].append(line)
    return [line for row in rows for line in sorted(row, key=lambda l: l[0])]


def _join(lines: list[_Line]) -> str:
    return " ".join(" ".join(l[4] for l in lines).split())


def _above(lines: list[_Line], label: str) -> str | None:
    """Cover value printed above its caption, e.g. '6 May 2018' above 'HELD ON'."""
    cap = next((l for l in lines if l[4] == label), None)
    values = [l for l in lines if cap and abs(l[0] - cap[0]) < 3 and l[3] <= cap[1] + 1]
    return max(values, key=lambda l: l[1])[4] if values else None


def _iso_date(text: str | None) -> str | None:
    for fmt in ("%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(text or "", fmt).date().isoformat()
        except ValueError:
            pass
    return None


def _label_rows(body: list[_Line], labels: str) -> dict[str, int] | None:
    """Index of each option label's line, searched from the end so "(A)" inside a stem does not
    start the options; None when one is missing."""
    rows: dict[str, int] = {}
    end = len(body)
    for label in reversed(labels):
        end = next((k for k in range(end - 1, -1, -1) if re.match(rf"\({label}\)(\s|$)", body[k][4])), -1)
        if end < 0:
            return None
        rows[label] = end
    return rows


def _option_labels(body: list[_Line]) -> tuple[str, dict[str, int]] | None:
    """The printed option labels, (A)-(D) or (1)-(4) in a few old papers, and the line of each."""
    return next(((ls, rows) for ls in ("ABCD", "1234") if (rows := _label_rows(body, ls))), None)


def _owner(body: list[_Line], rows: dict[str, int], x: float, y: float) -> str | None:
    """The option label nearest above-left of (x, y), the rightmost one when a row has several;
    None when no label is above-left of it."""
    owners = [(body[i], label) for label, i in rows.items() if body[i][1] <= y + ROW and body[i][0] <= x + 2]
    if not owners:
        return None
    top = max(o[0][1] for o in owners)
    return max((o for o in owners if o[0][1] > top - ROW), key=lambda o: o[0][0])[1]


def _stem_and_options(body: list[_Line]) -> tuple[str, list[str], str]:
    """Split a question body (reading order) into stem, the four options and their printed labels.

    Option fragments belong to the nearest label above-left of them, which keeps options apart when
    they sit two or four to a row and wrap."""
    found = _option_labels(body)
    if not found:
        return _join(body), [], ""
    labels, rows = found
    first = rows[labels[0]]
    parts: dict[str, list[_Line]] = {label: [] for label in labels}
    for line in body[first:]:
        parts[_owner(body, rows, line[0], line[1]) or labels[0]].append(line)
    options = [re.sub(r"^\(\w\)\s*", "", _join(parts[label])) for label in labels]
    return _join(body[:first]), options, labels


def _figure_slots(body: list[_Line], figures: list[Rect]) -> list[str]:
    """The slot of each figure (in the body's coordinates), "stem" or an option letter: a figure whose middle
    is level with or below an option label, and right of it, belongs to that option (the nearest
    such label, as for option text); a figure above the first label belongs to the stem."""
    found = _option_labels(body)
    if not found:
        return ["stem"] * len(figures)
    labels, rows = found
    owners = [_owner(body, rows, x0, (y0 + y1) / 2) for x0, y0, x1, y1 in figures]
    return ["ABCD"[labels.index(o)] if o else "stem" for o in owners]


@_pdf_stage()
def parse(data: bytes) -> ParsedPaper:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except RuntimeError as exc:
        raise UnsupportedLayout(f"not a readable PDF ({exc})") from exc
    with doc:
        pages = [_lines(page) for page in doc]
        footer = next((m for lines in pages for l in lines
                       if (m := re.fullmatch(r"(.+?)\s+\W\s+pdf\.questions\.examgoal\.com", l[4]))), None)
        if not footer:
            raise UnsupportedLayout("no ExamGOAL page footer ('<title> · pdf.questions.examgoal.com')")
        title = footer[1]
        year = re.search(r"\b(?:19|20)\d\d\b", title)
        exam = next((e for e in ("AIPMT", "NEET") if e in title.upper()), None)
        if not (year and exam):
            raise UnsupportedLayout(f"'{title}' is not a NEET or AIPMT paper with a year")
        cover, warnings = pages[0], []
        language = _above(cover, "LANGUAGE")
        if not language:
            warnings.append("cover has no LANGUAGE; assumed English")

        key_page, key_y = next(((i, l[1]) for i, lines in enumerate(pages) for l in lines
                                if l[4] == "Answer Key"), (len(pages), 0.0))
        questions: list[ParsedQuestion] = []
        sections: list[list] = []  # [name, printed count, parsed count]
        option_labels: dict[int, str] = {}
        running_over = None  # (question, body lines) that reached the page bottom without its rule
        for p in range(1, min(key_page + 1, len(pages))):
            page = doc[p]
            content = [l for l in pages[p] if l[1] > TOP and l[3] < BOTTOM and l[0] < RIGHT
                       and (p < key_page or l[1] < key_y)]
            starts = []  # (y, line, section heading name or None, printed count)
            for l in content:
                if l[0] < LEFT + 12 and re.fullmatch(r"Q\d+\.", l[4]):
                    starts.append((l[1], l, None, 0))
                elif l[4] in (*SUBJECTS, OUT_OF_SYLLABUS):
                    count = next((m for o in content if abs(o[1] - l[1]) < 2 * ROW
                                  and (m := re.fullmatch(r"(\d+) questions?", o[4]))), None)
                    if count:
                        starts.append((l[1], l, l[4], int(count[1])))
            starts.sort(key=lambda s: s[0])
            # Each question ends at the full-width rule drawn under it (or the next start / footer).
            stops = [s[0] for s in starts] + [BOTTOM] + ([key_y] if p == key_page else [])
            stops += [r.y0 for kind, box in page.get_bboxlog() if kind.endswith("-path")
                      and (r := pymupdf.Rect(box)).x0 < LEFT + 12 and r.x1 > RIGHT + 45 and r.height < 2]
            infos = page.get_image_info()  # hashes=True would identify images exactly but costs ~25x
            same = lambda info: (info["width"], info["height"], info["size"])  # noqa: E731
            placed = Counter(map(same, infos))
            images = [pymupdf.Rect(info["bbox"]) for info in infos if placed[same(info)] < TILE_PLACEMENTS]
            figures = lambda rect: [tuple(r & rect) for r in images  # noqa: E731
                                    if (r & rect).get_area() > 0.5 * r.get_area()]
            # A question that reached the page bottom without its rule goes on at the top of this page,
            # down to the first rule or start; its lines are read as if stacked under the first part.
            head_end = min(s for s in stops if s > TOP)
            head = [l for l in content if l[1] < head_end - ROW]
            cont = pymupdf.Rect(LEFT, TOP, RIGHT, head_end - 1)
            if running_over and (head or figures(cont)):
                q, body = running_over
                shift = q.rect[3] - cont.y0
                body += [(x0, y0 + shift, x1, y1 + shift, t) for x0, y0, x1, y1, t in _reading_order(head)]
                q.text, q.options, option_labels[q.number] = _stem_and_options(body)
                q.cont_rect = tuple(cont)
                figs = figures(cont)
                q.figure_slots = _figure_slots(body, q.figure_rects + [(x0, y0 + shift, x1, y1 + shift)
                                                                       for x0, y0, x1, y1 in figs])
                q.figure_rects += figs
                q.figure_pages += [p] * len(figs)
            elif head and questions:
                warnings.append(f"Q{questions[-1].number} may continue on page {p + 1}; "
                                f"only page {questions[-1].page + 1} is kept")
            running_over = None
            for y, qline, heading, printed in starts:
                if heading:
                    sections.append([heading, printed, 0])
                    continue
                bottom = min(s for s in stops if s > qline[3])
                rect = pymupdf.Rect(LEFT, y - 4, RIGHT, bottom - 1)  # stop short of the rule
                row = [l for l in content if abs(l[1] - y) < 4 and l is not qline]
                body = _reading_order([l for l in content if y + 4 < l[1] < bottom])
                number = int(qline[4][1:-1])
                text, options, option_labels[number] = _stem_and_options(body)
                section = sections[-1][0] if sections else None
                if sections:
                    sections[-1][2] += 1
                labels = [l[4] for l in sorted(row, key=lambda l: l[0]) if l[4] not in SUBJECTS and l[4] != "·"]
                subject = next((l[4] for l in row if l[4] in SUBJECTS), section if section in SUBJECTS else None)
                if not subject:
                    warnings.append(f"Q{number}: no subject printed")
                figs = figures(rect)
                questions.append(ParsedQuestion(
                    number=number,
                    subject=subject,
                    out_of_syllabus=section == OUT_OF_SYLLABUS,
                    kind=labels[0] if labels else "",
                    text=text,
                    options=options,
                    page=p,
                    rect=tuple(rect),
                    figure_rects=figs,
                    figure_pages=[p] * len(figs),
                    figure_slots=_figure_slots(body, figs),
                ))
                if bottom == BOTTOM:
                    running_over = questions[-1], body
        warnings += [f"Q{q.number}: options (A)-(D) not found in the text layer" for q in questions if not q.options]

        answer_key: dict[int, list[str]] = {}
        bonus: list[int] = []
        qr_only: list[int] = []  # no printed answer: it is only behind the solution's QR link
        for p in range(key_page, len(pages)):
            for l in pages[p]:
                m = re.fullmatch(r"(\d+)\.\s*(.+)", l[4])
                if not m or (p == key_page and l[1] <= key_y):
                    continue
                number, value = int(m[1]), m[2].upper()
                if option_labels.get(number) == "1234":  # the key prints the option's own label
                    value = value.translate(str.maketrans("1234", "ABCD"))
                if re.fullmatch(r"[A-D](\s*(,|/|&|OR|AND)\s*[A-D])*", value):
                    answer_key[number] = list(dict.fromkeys(re.findall(r"\b[A-D]\b", value)))
                elif re.search(r"BONUS|DROP|CANCEL|DELET", value):
                    bonus.append(number)
                elif value == "SCAN QR":
                    qr_only.append(number)
                else:
                    warnings.append(f"answer key entry '{l[4]}' not understood")

    if not questions:
        raise UnsupportedLayout("no numbered questions ('Q1.') found")
    numbers = [q.number for q in questions]
    if dupes := sorted(n for n, c in Counter(numbers).items() if c > 1):
        warnings.append(f"question numbers printed twice: {_nums(dupes)}")
    if missing := sorted(set(range(1, max(numbers) + 1)) - set(numbers)):
        warnings.append(f"missing question numbers: {_nums(missing)}")
    printed_total = _above(cover, "QUESTIONS")
    if printed_total and printed_total != str(len(questions)):
        warnings.append(f"cover says {printed_total} questions, parsed {len(questions)}")
    for name, printed, parsed in sections:
        if printed != parsed:
            warnings.append(f"section {name} says {printed} questions, parsed {parsed}")
    if qr_only:
        warnings.append(f"answer only behind the QR link: {_nums(qr_only)}")
    if key_page == len(pages):
        warnings.append("no answer key found")
    elif unkeyed := [n for n in numbers if n not in answer_key and n not in bonus and n not in qr_only]:
        warnings.append(f"no answer key entry for: {_nums(unkeyed)}")
    return ParsedPaper(
        title=title,
        slug=re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-"),
        exam=exam,
        year=int(year[0]),
        held_on=_iso_date(_above(cover, "HELD ON")),
        language=language or "English",
        questions=questions,
        answer_key=answer_key,
        bonus=bonus,
        warnings=warnings,
    )


def _nums(numbers: list[int]) -> str:
    return ", ".join(map(str, numbers))


@_pdf_stage()
def render(data: bytes, questions: list[ParsedQuestion], *, dpi: int = 150) -> dict[int, RenderedQuestion]:
    """PNG of each question region and of each figure in it, with the watermark removed. A question
    that runs over a page break is one PNG, the rest stacked under the first part."""
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        # The watermark is one image repeated by tiling patterns; emptying those patterns removes it.
        # ponytail: every image tiling pattern counts as watermark, check the pattern's image if a
        # paper ever draws real content with one.
        for xref in range(1, doc.xref_length()):
            if doc.xref_get_key(xref, "PatternType")[1] == "1" and b" Do" in (doc.xref_stream(xref) or b""):
                doc.update_stream(xref, b"")
        out = {}
        for q in questions:
            image = doc[q.page].get_pixmap(dpi=dpi, clip=q.rect)
            if q.cont_rect:
                image = _stacked(image, doc[q.page + 1].get_pixmap(dpi=dpi, clip=q.cont_rect))
            figures = zip(q.figure_pages or [q.page] * len(q.figure_rects), q.figure_rects)
            out[q.number] = RenderedQuestion(
                image=image.tobytes("png"),
                figures=[doc[p].get_pixmap(dpi=dpi, clip=r).tobytes("png") for p, r in figures],
            )
        return out


def _stacked(top: pymupdf.Pixmap, bottom: pymupdf.Pixmap) -> pymupdf.Pixmap:
    """One pixmap, white, with `bottom` under `top`, both at the left edge."""
    out = pymupdf.Pixmap(pymupdf.csRGB, (0, 0, max(top.width, bottom.width), top.height + bottom.height), False)
    out.clear_with(255)
    for part, y in ((top, 0), (bottom, top.height)):
        part.set_origin(0, y)
        out.copy(part, part.irect)
    return out
