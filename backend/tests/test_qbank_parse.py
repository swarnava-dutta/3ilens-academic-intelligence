"""qbank_parse on a synthetic paper drawn like an ExamGOAL "PYQ PDF": cover, subject sections, an
out-of-syllabus section, raster figures in stems and options, a question running over a page break, a tiled watermark
and an answer key."""
from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

import pymupdf
import pytest

import qbank_parse
from qbank_parse import UnsupportedLayout, parse, render

FOOTER = "NEET 2018 · pdf.questions.examgoal.com"
KEY = ("1. B", "2. A, B", "3. Bonus", "4. 3", "5. Scan QR")


def _text(page: pymupdf.Page, x: float, y: float, text: str, size: float = 10.5) -> None:
    page.insert_text((x, y), text, fontsize=size)


def _question(page: pymupdf.Page, y: float, number: int, body: list[tuple[float, float, str]],
              subject: str | None = None, rule: bool = True) -> float:
    """Qn. row, then body lines at (x, y offset), then the full-width rule; returns the next y."""
    _text(page, 34, y, f"Q{number}.")
    _text(page, 63, y, "MCQ (Single Correct Answer)", 7.5)
    if subject:
        _text(page, 174, y, "·", 7.5)
        _text(page, 183, y, subject, 7.5)
    for x, dy, text in body:
        _text(page, x, y + dy, text)
    end = y + max(dy for _, dy, _ in body) + 12
    _text(page, 516, end - 20, "Open solution", 6.5)
    if rule:
        _rule(page, end)
    return end + 25


def _rule(page: pymupdf.Page, y: float) -> None:
    page.draw_rect(pymupdf.Rect(33.8, y, 561.8, y + 0.75), color=None, fill=(0.9, 0.9, 0.9))


def _figure(page: pymupdf.Page, rect: pymupdf.Rect, rgb: tuple[int, int, int]) -> None:
    figure = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 16), False)
    figure.set_rect(figure.irect, rgb)
    page.insert_image(rect, pixmap=figure)


def _watermark(doc: pymupdf.Document, page: pymupdf.Page) -> None:
    """One half-transparent red image repeated over the page by a tiling pattern, as ExamGOAL does."""
    mask, image, pattern = doc.get_new_xref(), doc.get_new_xref(), doc.get_new_xref()
    doc.update_object(mask, "<</Type/XObject/Subtype/Image/Width 2/Height 2/ColorSpace/DeviceGray"
                            "/BitsPerComponent 8>>")
    doc.update_stream(mask, b"\x80" * 4)
    doc.update_object(image, f"<</Type/XObject/Subtype/Image/Width 2/Height 2/ColorSpace/DeviceRGB"
                             f"/BitsPerComponent 8/SMask {mask} 0 R>>")
    doc.update_stream(image, b"\xff\x00\x00" * 4)
    doc.update_object(pattern, f"<</Type/Pattern/PatternType 1/PaintType 1/TilingType 1/BBox[0 0 225 142]"
                               f"/XStep 225/YStep 142/Resources<</XObject<</W {image} 0 R>>>>>>")
    doc.update_stream(pattern, b"q 225 0 0 142 0 0 cm /W Do Q")
    resources = int(doc.xref_get_key(page.xref, "Resources")[1].split()[0])
    doc.xref_set_key(resources, "Pattern", f"<</PW {pattern} 0 R>>")
    first = page.get_contents()[0]
    doc.update_stream(first, b"q /Pattern cs /PW scn 0 0 595 842 re f Q\n" + doc.xref_stream(first))


def _paper_pdf(cover_total: str = "5", key: tuple[str, ...] = KEY) -> bytes:
    doc = pymupdf.open()
    for _ in range(4):  # cover, two question pages, answer key (new_page invalidates older Page objects)
        doc.new_page(width=595, height=842)
    cover, *body, answers = doc
    _text(cover, 51, 250, "NEET 2018", 38)
    cover_facts = ((65, "6 May 2018", "HELD ON"), (190, cover_total, "QUESTIONS"), (441, "English", "LANGUAGE"))
    for x, value, caption in cover_facts:
        _text(cover, x, 365, value, 15)
        _text(cover, x, 380, caption, 7)
    _text(cover, 51, 800, "pdf.questions.examgoal.com", 8)

    for page in body:
        _text(page, 34, 40, "ExamGOAL", 15)
        _text(page, 80, 788, "Keep practising on the ExamGOAL app", 9)
    page = body[0]
    _text(page, 34, 95, "Biology", 12)
    _text(page, 84, 95, "2 questions", 8.5)
    four_in_a_row = [(34 + 120 * i, 40, f"({letter}) {name}")
                     for i, (letter, name) in enumerate(zip("ABCD", ("Yeast", "Nostoc", "Amoeba", "Fern")))]
    y = _question(page, 125, 1, [(34, 19, "Which one of these is a prokaryote?"), *four_in_a_row])
    y = _question(page, y, 2, [
        (34, 19, "Match column I with column II."),
        (40, 38, "(A) Tidal volume"), (180, 38, "(i) 500 mL"),
        (40, 57, "(B) Residual volume"), (180, 57, "(ii) 1200 mL"),
        (34, 80, "(A) A-i, B-ii"), (274, 80, "(B) A-ii, B-i"),
        (34, 99, "(C) A-i, B-i"), (274, 99, "(D) A-ii, B-ii"),
    ])
    _text(page, 34, y, "Physics", 12)
    _text(page, 84, y, "2 questions", 8.5)
    # Q3 has a figure in its stem and one option per line, each a figure right of its label.
    _figure(page, pymupdf.Rect(34, y + 60, 234, y + 140), (0, 160, 0))
    for i in range(4):
        _figure(page, pymupdf.Rect(52, y + 153 + 25 * i, 132, y + 173 + 25 * i), (0, 0, 160))
    _question(page, y + 30, 3, [(34, 19, "A block rests on the wedge shown.")]
              + [(34, 135 + 25 * i, f"({letter})") for i, letter in enumerate("ABCD")])
    # Q4 numbers its options (1)-(4) and has no rule under it: it goes on at the top of the next page.
    _question(page, 680, 4, [(34, 19, "Which graph shows the motion?"),
                             (34, 40, "(1) Graph P"), (274, 40, "(2) Graph Q")], rule=False)

    page = body[1]
    _text(page, 34, 85, "(3) Graph R")
    _text(page, 274, 85, "(4) Graph S")
    # Q4's options sit two to a row; the figure under (3) and the one under (4) are those options.
    _figure(page, pymupdf.Rect(34, 95, 134, 135), (0, 0, 160))
    _figure(page, pymupdf.Rect(274, 95, 374, 135), (0, 0, 160))
    _rule(page, 150)
    _text(page, 34, 175, "Out of syllabus", 12)
    _text(page, 124, 175, "1 question", 8.5)
    _text(page, 34, 195, "These questions are on topics no longer in the current syllabus.", 8.5)
    _question(page, 225, 5, [
        (34, 19, "Which solution conducts electricity?"),
        (34, 40, "(A) Sodium chloride in"), (274, 40, "(B) Sugar in water"),
        (48, 59, "water"),
        (34, 78, "(C) Pure water"), (274, 78, "(D) Glucose in water"),
    ], subject="Chemistry")

    _text(answers, 34, 85, "Answer Key", 15)
    _text(answers, 34, 115, "Biology", 10.5)
    for i, entry in enumerate(key):
        _text(answers, 40 + 105 * i, 140, entry, 9)
    for page in (*body, answers):
        _text(page, 34, 829, FOOTER, 5.2)
    for page in body:
        _watermark(doc, page)
    return doc.tobytes()


def _tinted(png: bytes) -> bool:
    """Any reddish pixel (the watermark), as opposed to black text, grey rules and the green figure."""
    pix = pymupdf.Pixmap(png)
    samples = pix.samples
    return any(samples[i] - samples[i + 1] > 60 for i in range(0, len(samples), pix.n))


def test_parse_reads_cover_sections_options_figures_and_key():
    paper = parse(_paper_pdf())
    assert (paper.title, paper.slug, paper.exam, paper.year, paper.held_on, paper.language) == (
        "NEET 2018", "neet-2018", "NEET", 2018, "2018-05-06", "English")
    assert paper.warnings == ["answer only behind the QR link: 5"]
    q1, q2, q3, q4, q5 = paper.questions
    assert [(q.number, q.subject, q.out_of_syllabus, q.page) for q in paper.questions] == [
        (1, "Biology", False, 1), (2, "Biology", False, 1), (3, "Physics", False, 1), (4, "Physics", False, 1),
        (5, "Chemistry", True, 2)]
    assert {q.kind for q in paper.questions} == {"MCQ (Single Correct Answer)"}
    assert (q1.text, q1.options) == ("Which one of these is a prokaryote?", ["Yeast", "Nostoc", "Amoeba", "Fern"])
    # "(A)"/"(B)" inside the match list stay in the stem; the last (A)-(D) run is the options.
    assert q2.text == "Match column I with column II. (A) Tidal volume (i) 500 mL (B) Residual volume (ii) 1200 mL"
    assert q2.options == ["A-i, B-ii", "A-ii, B-i", "A-i, B-i", "A-ii, B-ii"]
    assert q3.options == ["", "", "", ""]  # option maths drawn as vector art has no text
    assert q5.options == ["Sodium chloride in water", "Sugar in water", "Pure water", "Glucose in water"]
    # Regions stop at the rule under each question and leave out the QR / "Open solution" column.
    assert q1.rect[3] < q2.rect[1] and q2.rect[3] < q3.rect[1] and q3.rect[3] < q4.rect[1]
    assert all(q.rect[2] < 516 for q in paper.questions)
    # Q4 reaches the page bottom without its rule; the rest is the top of the next page, down to the rule.
    assert [q.cont_rect for q in paper.questions].count(None) == 4
    assert q4.cont_rect == pytest.approx((28, 60, 505, 149)) and q4.rect[3] == pytest.approx(764)
    assert (q4.text, q4.options) == ("Which graph shows the motion?", ["Graph P", "Graph Q", "Graph R", "Graph S"])
    # Only the real figures count: never the watermark tiles placed all over the page.
    assert [len(q.figure_rects) for q in paper.questions] == [0, 0, 5, 2, 0]
    x0, y0, x1, y1 = q3.figure_rects[0]
    assert (x1 - x0, y1 - y0) == pytest.approx((200, 80)) and q3.rect[1] < y0 < y1 < q3.rect[3]
    assert (q3.figure_pages, q4.figure_pages) == ([1] * 5, [2, 2])
    assert q4.figure_rects[0] == pytest.approx((34, 95, 134, 135))
    # A figure above the first option label is the stem's; one after an option label is that option's.
    assert (q3.figure_slots, q4.figure_slots) == (["stem", "A", "B", "C", "D"], ["C", "D"])
    # Q4's key entry is its printed option label "3", which is C; "Scan QR" means no printed answer.
    assert paper.answer_key == {1: ["B"], 2: ["A", "B"], 4: ["C"]}
    assert paper.bonus == [3]


def test_parse_warns_when_counts_or_key_disagree():
    paper = parse(_paper_pdf(cover_total="6", key=KEY[:3]))
    assert paper.warnings == ["cover says 6 questions, parsed 5", "no answer key entry for: 4, 5"]


def test_render_removes_watermark_and_crops_figures():
    data = _paper_pdf()
    assert _tinted(pymupdf.open(stream=data)[1].get_pixmap(dpi=36).tobytes("png"))  # watermark is drawn
    paper = parse(data)
    shots = render(data, paper.questions, dpi=72)
    assert sorted(shots) == [1, 2, 3, 4, 5]
    assert [len(s.figures) for s in shots.values()] == [0, 0, 5, 2, 0]
    assert not any(_tinted(s.image) for s in shots.values())
    for number, rgb in ((3, (0, 160, 0)), (4, (0, 0, 160))):
        figure = pymupdf.Pixmap(shots[number].figures[0])
        assert figure.pixel(figure.width // 2, figure.height // 2) == rgb
    # Q4 is one image: the top of page 3 stacked under its part of page 2 (at 72 dpi a point is a pixel).
    q4 = paper.questions[3]
    image, first = pymupdf.Pixmap(shots[4].image), q4.rect[3] - q4.rect[1]
    assert image.height == pytest.approx(first + q4.cont_rect[3] - q4.cont_rect[1], abs=2)
    assert image.pixel(84 - 28, round(first + 115 - 60)) == (0, 0, 160)


@pytest.mark.parametrize("stages", [("parse", "parse"), ("render", "render"), ("parse", "render"), ("render", "parse")])
def test_pdf_stages_share_a_lock_until_documents_close(monkeypatch, stages):
    data = _paper_pdf()
    questions = parse(data).questions
    lock, guard = threading.Lock(), threading.Lock()
    opened, waiting, release = threading.Event(), threading.Event(), threading.Event()
    active = maximum = calls = 0
    original_open = pymupdf.open

    class ObservedLock:
        def __enter__(self):
            if not lock.acquire(blocking=False):
                waiting.set()
                assert lock.acquire(timeout=10)

        def __exit__(self, *_):
            lock.release()

    class Document:
        def __init__(self, doc):
            self.doc = doc

        def __enter__(self):
            return self

        def __exit__(self, *args):
            nonlocal active
            try:
                return self.doc.__exit__(*args)
            finally:
                with guard:
                    active -= 1

        def __iter__(self):
            return iter(self.doc)

        def __getitem__(self, key):
            return self.doc[key]

        def __getattr__(self, name):
            return getattr(self.doc, name)

    def tracked_open(*args, **kwargs):
        nonlocal active, maximum, calls
        with guard:
            active += 1
            maximum = max(maximum, active)
            calls += 1
            first = calls == 1
        if first:
            opened.set()
            assert release.wait(10)
        return Document(original_open(*args, **kwargs))

    def run(stage):
        return parse(data) if stage == "parse" else render(data, questions, dpi=36)

    monkeypatch.setattr(qbank_parse, "_PDF_LOCK", ObservedLock())
    monkeypatch.setattr(pymupdf, "open", tracked_open)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(run, stages[0])
        try:
            assert opened.wait(10)
            second = pool.submit(run, stages[1])
            assert waiting.wait(10)
            assert not first.done() and not second.done()
        finally:
            release.set()
        first.result(timeout=10)
        second.result(timeout=10)
    assert calls == 2 and maximum == 1 and active == 0


def test_unsupported_layout():
    doc = pymupdf.open()
    _text(doc.new_page(), 34, 100, "Q1.")
    with pytest.raises(UnsupportedLayout, match="footer"):
        parse(doc.tobytes())
    _text(doc[0], 34, 829, "JEE Main 2024 · pdf.questions.examgoal.com", 5.2)
    with pytest.raises(UnsupportedLayout, match="not a NEET or AIPMT"):
        parse(doc.tobytes())
    with pytest.raises(UnsupportedLayout, match="readable"):
        parse(b"not a pdf")
