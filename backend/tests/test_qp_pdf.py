"""Printable papers and keys (qp_pdf): questions numbered in test order and never split across pages,
the source paper's header row cut from each question image, an answer sheet the typed-sheet gate
never reads as a typed list, and a key PDF that the key-only upload path turns into an all-MCQ
rubric with no AI call. The live check that the tick reader grades the answer sheet is
.run/journeys/qp_live_check.py (real AI calls)."""
from __future__ import annotations

import re
from types import SimpleNamespace

import pymupdf
import pytest
from PIL import Image, ImageDraw

import ai
import answer_keys
import qp_pdf
import typed_sheets
from config import get_settings


def _question_png(rel: str, height: int = 180, header: bool = True) -> str:
    """A stored-PNG stand-in under artifact_dir: a header text row (ink 10-28 px), white, then a body."""
    path = get_settings().artifact_dir / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (995, height), "white")
    draw = ImageDraw.Draw(image)
    if header:
        draw.rectangle((10, 10, 120, 28), fill="black")
    draw.rectangle((10, 50, 900, height - 20), fill=(40, 40, 40))
    image.save(path)
    return rel


def _questions(sections: dict[str, int], height: int = 180) -> list[SimpleNamespace]:
    rel = _question_png(f"question_bank/p/q{height:03d}.png", height)
    return [SimpleNamespace(section=name, image_path=rel) for name, count in sections.items() for _ in range(count)]


def _mcq_rubric(total: int) -> dict:
    return {"name": "t", "questions": [
        {"question": n, "question_type": "mcq", "max_marks": 4, "options": ["a", "b", "c", "d"], "correct_option": "A"}
        for n in range(1, total + 1)
    ]}


def test_question_image_cuts_the_source_header_row():
    root = get_settings().artifact_dir
    image = qp_pdf.question_image(root / _question_png("question_bank/p/q001.png", 120))
    # header ink 10-28, white 29-49, body from 50: cut half-way through the gap (39)
    assert (image.width, image.height, image.n) == (995, 120 - 39, 1)
    # no separate first text row (the body's ink runs past the scanned band): kept whole
    assert qp_pdf.question_image(root / _question_png("question_bank/p/q002.png", 120, header=False)).height == 120


def test_paper_explains_own_practice_and_institute_grading_and_prints_version():
    version = "012345abcdef"
    paper = qp_pdf.paper_pdf("Practice", _questions({"Physics": 1}), code="17", version=version)
    with pymupdf.open(stream=paper) as doc:
        cover = " ".join(doc[0].get_text().split())
        assert qp_pdf.DEFAULT_INSTRUCTIONS[-1] in cover
        assert all(f"Paper ID: Code 17, version {version}" in page.get_text() for page in doc)
    key = qp_pdf.key_pdf("Practice", [(1, ["A"], "Physics")], code="17", version=version)
    with pymupdf.open(stream=key) as doc:
        assert f"Paper ID: Code 17, version {version}" in doc[0].get_text()
    assert answer_keys.extract(key, None).paper_code == "Code 17"


def test_paper_numbers_questions_in_order_and_never_splits_one():
    qs = _questions({"Physics": 6, "Chemistry": 6}, height=600)
    tall = _question_png("question_bank/p/q900.png", 4000)  # taller than a page: shrunk to fit
    qs[3] = SimpleNamespace(section="Physics", image_path=tall)
    data = qp_pdf.paper_pdf("Physics – Laws of Motion", qs, duration_min=30, instructions="Use a blue pen.", code="17")
    with pymupdf.open(stream=data) as doc:
        cover = doc[0].get_text()
        for text in ("Physics - Laws of Motion", "Code 17", "12 questions", "48 marks", "30 minutes",
                     "Questions 1-6 (6)", "Questions 7-12 (6)", "Use a blue pen."):
            assert text in cover
        numbers, headings, images = [], [], 0
        for page in doc.pages(1, doc.page_count - 1):
            for info in page.get_image_info():
                images += 1
                assert qp_pdf.TOP - 0.5 <= info["bbox"][1] and info["bbox"][3] <= qp_pdf.BOTTOM + 0.5
            lines = page.get_text().splitlines()
            numbers += [int(m.group(1)) for line in lines if (m := re.fullmatch(r"(\d+)\.", line))]
            headings += [line for line in lines if line in ("Physics", "Chemistry")]
        assert images == 12 and numbers == list(range(1, 13)) and headings == ["Physics", "Chemistry"]
        assert all(f"Page {i} of {doc.page_count}" in doc[i - 1].get_text() for i in range(1, doc.page_count + 1))

        sheet = doc[-1]
        text = sheet.get_text()
        assert "Answer sheet" in text and "Physics: 1-6" in text and "Chemistry: 7-12" in text
        curves = sum(1 for path in sheet.get_drawings() for item in path["items"] if item[0] == "c")
        assert curves == 12 * 4 * 4  # 4 bubbles per question, 4 curves per circle
        labels = [int(w[4]) for w in sheet.get_text("words") if w[4].isdigit() and qp_pdf.GRID_TOP - 5 < w[1] < qp_pdf.BOTTOM]
        assert sorted(labels) == list(range(1, 13))


def test_answer_sheet_takes_100_questions_per_page():
    centres = qp_pdf.bubble_centres(180)
    assert centres[100][0] == 0 and centres[101][0] == 1 and centres[180][0] == 1
    assert centres[26][1]["A"][1] == centres[1][1]["A"][1]  # column-major: 26 heads the second column
    ys = [bubbles["A"][1] for _page, bubbles in centres.values()]
    assert max(ys) + qp_pdf.BUBBLE_R < qp_pdf.BOTTOM and min(ys) - qp_pdf.BUBBLE_R > qp_pdf.GRID_TOP
    rightmost = max(bubbles["D"][0] for _page, bubbles in centres.values())
    assert rightmost + qp_pdf.BUBBLE_R < qp_pdf.A4.width - qp_pdf.MARGIN

    data = qp_pdf.paper_pdf("Long", _questions({"Physics": 101}, height=150))
    with pymupdf.open(stream=data) as doc:
        assert "Answer sheet (continued)" in doc[-1].get_text() and "Answer sheet" in doc[-2].get_text()


def test_the_paper_and_its_answer_sheet_are_never_read_as_a_typed_answer_list():
    data = qp_pdf.paper_pdf("Test", _questions({"Physics": 12}))
    assert typed_sheets.route(data, _mcq_rubric(12)).path == typed_sheets.PATH_KEEP
    with pymupdf.open(stream=data) as doc, pymupdf.open() as sheet:
        sheet.insert_pdf(doc, from_page=doc.page_count - 1)
        only_sheet = sheet.tobytes()
    assert typed_sheets.route(only_sheet, _mcq_rubric(12)).path == typed_sheets.PATH_KEEP


def _entries(total: int) -> list[tuple[int, list[str], str]]:
    sections = ["Physics"] * 45 + ["Chemistry"] * 45 + ["Botany"] * 45 + ["Zoology"] * 45
    out = [(n, ["ABCD"[n % 4]], sections[(n - 1) * 180 // total]) for n in range(1, total + 1)]
    out[6] = (7, ["A", "C"], out[6][2])
    out[10] = (11, [], out[10][2])
    return out


def test_key_pdf_reads_back_from_its_text_layer_without_ai():
    key = qp_pdf.key_pdf("NEET mock", _entries(180), code="17")
    with pymupdf.open(stream=key) as doc:
        assert doc.page_count == 1  # 180 entries and 4 headings
    extraction = answer_keys.extract(key, None)
    assert extraction.method == "parsed" and extraction.paper_code == "Code 17"
    got = {e.question: e.option for e in extraction.entries}
    assert got == {n: "ABCD"[n % 4] for n in range(1, 181) if n not in (7, 11)}
    accepted, bonus, _warnings = answer_keys.special_entries(extraction)
    assert accepted == {7: ["A", "C"]} and bonus == [11]


@pytest.mark.parametrize("total", [20, 180])
def test_key_pdf_becomes_a_key_only_rubric_with_no_ai(bare_client, monkeypatch, total):
    monkeypatch.setattr(ai, "parse_rubric", lambda **_: (_ for _ in ()).throw(AssertionError("AI drafting called")))
    key = qp_pdf.key_pdf("Practice 1", _entries(total), code="17")
    r = bare_client.post("/api/rubrics/parse", files={"file": ("Practice 1 key.pdf", key, "application/pdf")})
    assert r.status_code == 200, r.text
    body = r.json()
    qs = {q["question"]: q for q in body["draft"]["questions"]}
    assert body["source"] == "pdf" and body["ai_drafted_questions"] == []
    assert len(qs) == total and all(q["question_type"] == "mcq" and q["max_marks"] == 4 for q in qs.values())
    assert all(qs[n].get("correct_option") == "ABCD"[n % 4] for n in qs if n not in (7, 11))
    assert qs[7]["accepted_options"] == ["A", "C"] and qs[11]["bonus"] is True
    assert body["draft"]["marking_policy"]["negative_marks"] == 1 and body["draft"]["paper_code"] == "Code 17"
    if total == 180:
        assert qs[1]["subject"] == "Physics" and qs[180]["subject"] == "Biology"


@pytest.mark.parametrize("letters", [["A", "D"], []])
def test_exported_trailing_alternative_or_bonus_is_preserved_by_intake(bare_client, letters):
    entries = [(n, ["B"], "Physics") for n in range(1, 20)] + [(20, letters, "Physics")]
    key = qp_pdf.key_pdf("Practice", entries)
    with pymupdf.open(stream=key) as doc:
        assert f"20. {'A or D' if letters else 'Bonus'}" in doc[0].get_text()
    response = bare_client.post("/api/rubrics/parse", files={"file": ("key.pdf", key, "application/pdf")})
    assert response.status_code == 200, response.text
    questions = response.json()["draft"]["questions"]
    assert len(questions) == 20
    if letters:
        assert questions[-1]["accepted_options"] == letters
    else:
        assert questions[-1]["bonus"] is True
