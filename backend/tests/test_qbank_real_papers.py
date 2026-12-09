"""Regression facts for the 51 local ExamGOAL NEET/AIPMT papers.

Set QBANK_REAL_PAPERS_DIR to use another corpus directory. Missing directories
skip this module; deselect it with -k "not qbank_real_papers".
The PDFs stay in place: only their bytes are read, and nothing is rendered.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from qbank_parse import parse

PAPERS_DIR = Path(os.environ.get("QBANK_REAL_PAPERS_DIR", r"H:\3ilens\.run\neet-papers"))
pytestmark = pytest.mark.skipif(
    not PAPERS_DIR.is_dir(),
    reason=f"ExamGOAL corpus unavailable at {PAPERS_DIR}; set QBANK_REAL_PAPERS_DIR",
)

# Captured once from parse(): title, slug, year, language, question count,
# in syllabus, out of syllabus, questions with figures, key entries, bonuses, warnings.
# Keys are PDF filename stems; neet-2022.pdf has the slug neet-2022-phase-1.
GOLDEN = {
    'aipmt-1988': ('AIPMT 1988', 'aipmt-1988', 1988, 'English', 132, 117, 15, 1, 132, 0, ()),
    'aipmt-1989': ('AIPMT 1989', 'aipmt-1989', 1989, 'English', 165, 137, 28, 5, 165, 0, ()),
    'aipmt-1990': ('AIPMT 1990', 'aipmt-1990', 1990, 'English', 159, 134, 25, 2, 159, 0, ()),
    'aipmt-1991': ('AIPMT 1991', 'aipmt-1991', 1991, 'English', 181, 152, 29, 2, 181, 0, ()),
    'aipmt-1992': ('AIPMT 1992', 'aipmt-1992', 1992, 'English', 187, 158, 29, 3, 186, 0, ('answer only behind the QR link: 66',)),
    'aipmt-1993': ('AIPMT 1993', 'aipmt-1993', 1993, 'English', 207, 175, 32, 2, 207, 0, ()),
    'aipmt-1994': ('AIPMT 1994', 'aipmt-1994', 1994, 'English', 200, 172, 28, 4, 199, 0, ('answer only behind the QR link: 163',)),
    'aipmt-1995': ('AIPMT 1995', 'aipmt-1995', 1995, 'English', 187, 154, 33, 8, 187, 0, ()),
    'aipmt-1996': ('AIPMT 1996', 'aipmt-1996', 1996, 'English', 186, 159, 27, 7, 184, 0, ('answer only behind the QR link: 155, 166',)),
    'aipmt-1997': ('AIPMT 1997', 'aipmt-1997', 1997, 'English', 192, 161, 31, 6, 190, 0, ('answer only behind the QR link: 85, 102',)),
    'aipmt-1998': ('AIPMT 1998', 'aipmt-1998', 1998, 'English', 200, 163, 37, 6, 199, 0, ('answer only behind the QR link: 130',)),
    'aipmt-1999': ('AIPMT 1999', 'aipmt-1999', 1999, 'English', 200, 169, 31, 5, 200, 0, ()),
    'aipmt-2000': ('AIPMT 2000', 'aipmt-2000', 2000, 'English', 200, 176, 24, 11, 200, 0, ()),
    'aipmt-2001': ('AIPMT 2001', 'aipmt-2001', 2001, 'English', 200, 173, 27, 8, 200, 0, ()),
    'aipmt-2002': ('AIPMT 2002', 'aipmt-2002', 2002, 'English', 200, 182, 18, 10, 200, 0, ()),
    'aipmt-2003': ('AIPMT 2003', 'aipmt-2003', 2003, 'English', 200, 178, 22, 14, 200, 0, ()),
    'aipmt-2004': ('AIPMT 2004', 'aipmt-2004', 2004, 'English', 200, 176, 24, 10, 200, 0, ()),
    'aipmt-2005': ('AIPMT 2005', 'aipmt-2005', 2005, 'English', 200, 178, 22, 19, 200, 0, ()),
    'aipmt-2006': ('AIPMT 2006', 'aipmt-2006', 2006, 'English', 200, 178, 22, 11, 200, 0, ()),
    'aipmt-2007': ('AIPMT 2007', 'aipmt-2007', 2007, 'English', 200, 170, 30, 16, 200, 0, ()),
    'aipmt-2008': ('AIPMT 2008', 'aipmt-2008', 2008, 'English', 200, 171, 29, 17, 200, 0, ()),
    'aipmt-2009': ('AIPMT 2009', 'aipmt-2009', 2009, 'English', 200, 173, 27, 19, 200, 0, ()),
    'aipmt-2010-mains': ('AIPMT 2010 Mains', 'aipmt-2010-mains', 2010, 'English', 120, 109, 11, 20, 120, 0, ()),
    'aipmt-2010-prelims': ('AIPMT 2010 Prelims', 'aipmt-2010-prelims', 2010, 'English', 200, 182, 18, 16, 200, 0, ()),
    'aipmt-2011-mains': ('AIPMT 2011 Mains', 'aipmt-2011-mains', 2011, 'English', 120, 108, 12, 19, 120, 0, ()),
    'aipmt-2011-prelims': ('AIPMT 2011 Prelims', 'aipmt-2011-prelims', 2011, 'English', 200, 165, 35, 19, 200, 0, ()),
    'aipmt-2012-mains': ('AIPMT 2012 Mains', 'aipmt-2012-mains', 2012, 'English', 120, 105, 15, 19, 120, 0, ()),
    'aipmt-2012-prelims': ('AIPMT 2012 Prelims', 'aipmt-2012-prelims', 2012, 'English', 200, 171, 29, 21, 200, 0, ()),
    'aipmt-2014': ('AIPMT 2014', 'aipmt-2014', 2014, 'English', 180, 162, 18, 20, 180, 0, ()),
    'aipmt-2015-cancelled-paper': ('AIPMT 2015 Cancelled Paper', 'aipmt-2015-cancelled-paper', 2015, 'English', 180, 155, 25, 24, 180, 0, ()),
    'aipmt-2015': ('AIPMT 2015', 'aipmt-2015', 2015, 'English', 180, 151, 29, 13, 180, 0, ()),
    'neet-2013-karnataka': ('NEET 2013 (Karnataka)', 'neet-2013-karnataka', 2013, 'English', 180, 162, 18, 23, 180, 0, ()),
    'neet-2013': ('NEET 2013', 'neet-2013', 2013, 'English', 180, 158, 22, 27, 180, 0, ()),
    'neet-2016-phase-1': ('NEET 2016 Phase 1', 'neet-2016-phase-1', 2016, 'English', 180, 156, 24, 8, 179, 0, ('answer only behind the QR link: 142',)),
    'neet-2016-phase-2': ('NEET 2016 Phase 2', 'neet-2016-phase-2', 2016, 'English', 180, 155, 25, 20, 180, 0, ()),
    'neet-2017': ('NEET 2017', 'neet-2017', 2017, 'English', 180, 156, 24, 16, 180, 0, ()),
    'neet-2018': ('NEET 2018', 'neet-2018', 2018, 'English', 180, 152, 28, 14, 180, 0, ()),
    'neet-2019-odisha': ('NEET 2019 (Odisha)', 'neet-2019-odisha', 2019, 'English', 180, 151, 29, 13, 180, 0, ()),
    'neet-2019': ('NEET 2019', 'neet-2019', 2019, 'English', 180, 154, 26, 15, 180, 0, ()),
    'neet-2020-phase-1': ('NEET 2020 Phase 1', 'neet-2020-phase-1', 2020, 'English', 180, 156, 24, 8, 180, 0, ()),
    'neet-2020-phase-2': ('NEET 2020 Phase 2', 'neet-2020-phase-2', 2020, 'English', 180, 153, 27, 19, 180, 0, ()),
    'neet-2021': ('NEET 2021', 'neet-2021', 2021, 'English', 200, 168, 32, 23, 200, 0, ()),
    'neet-2022-phase-2': ('NEET 2022 Phase 2', 'neet-2022-phase-2', 2022, 'English', 200, 170, 30, 20, 200, 0, ()),
    'neet-2022': ('NEET 2022 Phase 1', 'neet-2022-phase-1', 2022, 'English', 200, 168, 32, 18, 200, 0, ()),
    'neet-2023-manipur': ('NEET 2023 Manipur', 'neet-2023-manipur', 2023, 'English', 200, 168, 32, 20, 200, 0, ()),
    'neet-2023': ('NEET 2023', 'neet-2023', 2023, 'English', 200, 166, 34, 22, 200, 0, ()),
    'neet-2024-re-examination': ('NEET 2024 (Re-Examination)', 'neet-2024-re-examination', 2024, 'English', 200, 200, 0, 26, 200, 0, ()),
    'neet-2024': ('NEET 2024', 'neet-2024', 2024, 'English', 200, 200, 0, 33, 200, 0, ()),
    'neet-2025': ('NEET 2025', 'neet-2025', 2025, 'English', 180, 180, 0, 24, 180, 0, ()),
    'neet-2026': ('NEET 2026', 'neet-2026', 2026, 'English', 180, 180, 0, 23, 180, 0, ()),
    're-neet-2026': ('RE-NEET 2026', 're-neet-2026', 2026, 'English', 180, 180, 0, 31, 180, 0, ()),
}


@pytest.fixture(scope="module")
def parsed_papers():
    """Cache one parse per PDF for the golden and hand-checked assertions."""
    return {
        filename: parse((PAPERS_DIR / f"{filename}.pdf").read_bytes())
        for filename in GOLDEN
    }


def test_real_paper_corpus_is_complete():
    assert len(GOLDEN) == 51
    assert {path.name for path in PAPERS_DIR.glob("*.pdf")} == {
        f"{filename}.pdf" for filename in GOLDEN
    }


@pytest.mark.parametrize("filename", GOLDEN)
def test_real_paper_golden_facts(filename, parsed_papers):
    paper = parsed_papers[filename]
    expected = GOLDEN[filename]
    questions = paper.questions
    assert [q.number for q in questions] == list(range(1, len(questions) + 1))
    assert (
        paper.title, paper.slug, paper.year, paper.language, len(questions),
        sum(not q.out_of_syllabus for q in questions),
        sum(q.out_of_syllabus for q in questions),
        sum(bool(q.figure_rects) for q in questions),
        len(paper.answer_key), len(paper.bonus),
    ) == expected[:-1]
    assert set(paper.warnings) == set(expected[-1])
    assert all(w.startswith("answer only behind the QR link: ") for w in paper.warnings)


def test_neet_2018_hand_checked_facts(parsed_papers):
    paper = parsed_papers["neet-2018"]
    assert len(paper.questions) == 180
    assert sum(bool(q.figure_rects) for q in paper.questions) == 14
    assert paper.answer_key[91] == ["A", "B"]


def test_aipmt_2010_mains_hand_checked_answer(parsed_papers):
    assert parsed_papers["aipmt-2010-mains"].answer_key[42] == ["A"]


@pytest.mark.parametrize("filename,number", [
    ("aipmt-1994", 163),
    ("aipmt-2011-prelims", 102),
    ("aipmt-2011-prelims", 131),
    ("aipmt-2011-prelims", 151),
    ("aipmt-2012-prelims", 158),
    ("aipmt-2014", 98),
    ("aipmt-2015-cancelled-paper", 96),
    ("neet-2021", 168),
    ("neet-2022-phase-2", 130),
    ("neet-2025", 157),
    ("re-neet-2026", 162),
])
def test_real_paper_hand_checked_page_continuations(filename, number, parsed_papers):
    question = next(q for q in parsed_papers[filename].questions if q.number == number)
    assert question.cont_rect is not None

