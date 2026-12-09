"""POST /api/question-bank/tests and GET /api/question-bank/images/{path}. Bank rows are created
directly with the models and the PNGs are tiny files under the test's artifact dir; any PDF or AI
entry point fails the test."""
from __future__ import annotations

import pytest

from tests.test_contract import check_interface

ROUTE = "/api/question-bank/tests"
IMAGES = "/api/question-bank/images/"
SECTIONS = {"Physics": "Physics", "Chemistry": "Chemistry", "Botany": "Biology", "Zoology": "Biology"}
DIFFICULTIES = ("easy", "medium", "hard")
NEET = {"Physics": 45, "Chemistry": 45, "Botany": 45, "Zoology": 45}
CACHE = "public, max-age=31536000, immutable"
# Physics rows of neet-2018 after the 100 canonical ones: never drawn / drawn only when asked
DUPLICATE, BONUS, UNANSWERED, OUT_OF_SYLLABUS, FLAGGED = (f"neet-2018-q{n}" for n in range(101, 106))
TAGGED = ["question_text", "options", "chapter", "topic", "question_format", "difficulty", "solution"]


def answer(qid: str) -> list[str]:
    return ["ABCD"[int(qid[-3:]) % 4]]


def test_chapter_filter_leaves_other_blueprint_subjects_available(bank):
    response = bank.post(ROUTE, json={"blueprint": {"Physics": 5, "Chemistry": 5, "Biology": 10},
                                      "chapters": ["Physics 0"], "seed": 7})
    assert response.status_code == 200, response.text
    data = response.json()
    check_interface(data, "MockTest")
    assert data["total"] == 20
    assert all(q["chapter"] == "Physics 0" for q in data["questions"] if q["section"] == "Physics")
    assert len({q["qid"] for q in data["questions"]}) == 20


def _forbidden(name: str):
    def _raise(*_args, **_kwargs):
        raise AssertionError(f"{name} must not be called")

    return _raise


@pytest.fixture
def bank(bare_client, forbid_ai, png_bytes, monkeypatch):
    """neet-2018 and neet-2019 (English), 25 canonical questions per section each: 50 per section,
    200 in all. Question i of a section has chapter '<section> <i % 2>' and difficulty
    DIFFICULTIES[i % 3]. neet-2018 also holds a duplicate, a bonus, an unanswered, an
    out-of-syllabus and a flagged (solution note) Physics question. Q1 of each paper has one figure
    (option B's), Q2 more than one correct answer, Q3 no tags and no solution; the rest are
    tagged with a solution."""
    import database
    import pymupdf
    import qbank_parse
    import qbank_tag
    from config import get_settings

    for module, name in ((qbank_parse, "parse"), (qbank_parse, "render"), (qbank_tag, "tag_questions"),
                         (pymupdf, "open")):
        monkeypatch.setattr(module, name, _forbidden(f"{module.__name__}.{name}"))
    root = get_settings().artifact_dir / "question_bank"
    with database.SessionLocal() as db:
        for year in (2018, 2019):
            slug = f"neet-{year}"
            paper = database.BankPaper(
                slug=slug, language="English", title=f"NEET {year}", exam="NEET", year=year,
                file_sha256=f"{year:064d}", source_name=f"{slug}.pdf",
            )
            db.add(paper)
            db.flush()
            (root / f"{slug}-en").mkdir(parents=True)
            specs = [
                (section, f"{section} {i % 2}", DIFFICULTIES[i % 3], {})
                for section in SECTIONS for i in range(25)
            ]
            if year == 2018:
                specs += [("Physics", "Physics 0", "easy", extra) for extra in (
                    {"content_hash": "neet-2018-q001"}, {"bonus": True}, {"answer": []}, {"out_of_syllabus": True},
                    {"solution_note": "No printed answer."},
                )]
            rows = []
            for number, (section, chapter, difficulty, extra) in enumerate(specs, start=1):
                qid = f"{slug}-q{number:03d}"
                stem = f"question_bank/{slug}-en/q{number:03d}"
                figures = [f"{stem}-fig1.png"] if number == 1 else []
                for path in [f"{stem}.png", *figures]:
                    (root.parent / path).write_bytes(png_bytes)
                rows.append(database.BankQuestion(**{
                    "paper_id": paper.id, "number": number, "qid": qid, "section": section,
                    "subject": SECTIONS[section], "chapter": chapter, "topic": f"{chapter} topic",
                    "question_format": "single_correct", "difficulty": difficulty,
                    "question_text": f"Question {qid}", "options": ["1", "2", "3", "4"], "answer": answer(qid),
                    "image_path": f"{stem}.png", "figure_paths": figures, "figure_slots": ["B"] * len(figures),
                    "answer_type": "multiple" if number == 2 else "single", "content_hash": qid,
                    **({} if number == 3 else {
                        "solution": f"Steps for {qid}. Answer: ({answer(qid)[0]})", "ai_generated": TAGGED,
                        "ai_model": "claude-sonnet-5-5",
                    }),
                    **extra,
                }))
            db.add_all(rows)
            db.flush()
            if year == 2018:
                rows[100].duplicate_of = rows[0].id
        db.commit()
    return bare_client


def draw(client, **body):
    return client.post(ROUTE, json=body)


def qids(response) -> list[str]:
    return [q["qid"] for q in response.json()["questions"]]


def test_default_pattern_is_the_180_question_neet_paper_in_section_order(bank):
    response = draw(bank)
    assert response.status_code == 200, response.text
    data = response.json()
    check_interface(data, "MockTest")
    assert data["pattern"] == "neet" and data["blueprint"] == NEET and data["total"] == 180
    assert isinstance(data["seed"], int)
    questions = data["questions"]
    assert [q["section"] for q in questions] == [s for s, n in NEET.items() for _ in range(n)]
    ids = qids(response)
    assert len(set(ids)) == 180 and not {DUPLICATE, BONUS, UNANSWERED, OUT_OF_SYLLABUS, FLAGGED} & set(ids)
    assert data["answer_key"] == {qid: answer(qid) for qid in ids}
    untagged = {qid for qid in ids if qid.endswith("-q003")}
    assert data["solutions"] == {
        qid: {"text": f"Steps for {qid}. Answer: ({answer(qid)[0]})", "note": "", "ai_generated": True,
              "ai_model": "claude-sonnet-5-5"}
        for qid in ids if qid not in untagged
    }
    first = questions[0]
    assert set(first) == {
        "qid", "section", "chapter", "topic", "difficulty", "question_format", "question_text", "options",
        "image_url", "figure_urls", "figure_slots", "answer_type", "ai_generated", "ai_model", "source",
    }
    paper, number = first["qid"].rsplit("-q", 1)
    year = int(paper[-4:])
    assert first["source"] == {"paper": paper, "title": f"NEET {year}", "year": year, "number": int(number)}
    assert first["image_url"] == f"{IMAGES}{paper}-en/q{number}.png"
    assert "answer" not in first


def test_other_exam_patterns(bank):
    every = draw(bank, pattern="neet-200")
    assert every.status_code == 200, every.text
    assert every.json()["total"] == 200 and len(set(qids(every))) == 200  # the whole canonical pool
    firsts = [q for q in every.json()["questions"] if q["qid"][-3:] in ("001", "002", "003")]
    assert len(firsts) == 6
    for q in firsts:
        number = int(q["qid"][-3:])
        assert q["figure_slots"] == (["B"] if number == 1 else [])
        assert q["answer_type"] == ("multiple" if number == 2 else "single")
        assert (q["ai_generated"], q["ai_model"]) == (([], None) if number == 3 else (TAGGED, "claude-sonnet-5-5"))
    mains = draw(bank, pattern="aipmt-mains")
    assert mains.json()["blueprint"] == {"Physics": 30, "Chemistry": 30, "Botany": 30, "Zoology": 30}
    assert mains.json()["total"] == 120


def test_practice_blueprint_with_filters(bank):
    filters = {"years": [2019, 2019], "chapters": ["Physics 0", "Botany 0", "Zoology 1"],
               "difficulties": ["easy", "hard"]}
    response = draw(bank, blueprint={"Physics": 9, "Biology": 12}, seed=3, **filters)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["blueprint"] == {"Physics": 9, "Biology": 12} and data["total"] == 21
    questions = data["questions"]
    assert [q["section"] for q in questions[:9]] == ["Physics"] * 9
    assert {q["section"] for q in questions[9:]} <= {"Botany", "Zoology"}
    for q in questions:
        assert q["source"]["year"] == 2019
        assert q["chapter"] in filters["chapters"] and q["difficulty"] in filters["difficulties"]
    short = draw(bank, blueprint={"Physics": 10}, **filters)  # 9 Physics questions match
    assert short.status_code == 422 and short.json()["code"] == "not_enough_questions"
    assert "Physics" in short.json()["detail"]


def test_same_seed_same_draw(bank):
    first, again, other = draw(bank, seed=42), draw(bank, seed=42), draw(bank, seed=43)
    assert qids(first) == qids(again) and qids(first) != qids(other)
    unseeded = draw(bank, blueprint={"Chemistry": 20})
    repeat = draw(bank, blueprint={"Chemistry": 20}, seed=unseeded.json()["seed"])
    assert qids(unseeded) == qids(repeat)


def test_warm_draw_reuses_validated_payloads_and_only_checks_paper_stamp(bank, monkeypatch):
    import database
    from sqlalchemy import event
    from routers import question_bank_routes
    from schemas import MockTest

    rendered = []
    original = question_bank_routes._question

    def record_question(row):
        rendered.append(row.qid)
        return original(row)

    monkeypatch.setattr(question_bank_routes, "_question", record_question)
    body = {"blueprint": {"Chemistry": 8, "Physics": 12}, "seed": 42}
    first = draw(bank, **body)
    assert first.status_code == 200, first.text
    MockTest.model_validate(first.json())
    assert len(rendered) == 20

    statements = []

    def record_sql(_conn, _cursor, sql, *_):
        if "bank_papers" in sql or "bank_questions" in sql:
            statements.append(sql)

    engine = database.get_engine()
    event.listen(engine, "before_cursor_execute", record_sql)
    try:
        again = draw(bank, **body)
    finally:
        event.remove(engine, "before_cursor_execute", record_sql)

    assert again.status_code == 200, again.text
    assert MockTest.model_validate(again.json()).model_dump(mode="json") == first.json()
    assert len(rendered) == 20
    assert len(statements) == 1, statements
    assert statements[0].startswith("SELECT count(bank_papers.id)")
    assert "bank_questions" not in statements[0]


@pytest.mark.parametrize("body", [
    {"blueprint": {"Zoology": 5, "Physics": 7}, "seed": 19},
    {"blueprint": {"Biology": 10, "Chemistry": 9}, "seed": 42},
    {"blueprint": {"Physics": 9}, "seed": 3, "years": (2019, 2019),
     "chapters": ["Physics 0", "Physics 0"], "difficulties": ["hard", "easy", "easy"]},
    {"blueprint": {"Physics": 20}, "seed": 7, "include_flagged": True,
     "include_out_of_syllabus": True, "exclude_qids": ["neet-2018-q001", "neet-2019-q002"]},
])
def test_cached_draw_matches_uncached_selection_and_blueprint_order(bank, body):
    import database
    import question_bank
    from schemas import MockTest

    with database.SessionLocal() as db:
        expected = [q.qid for q in question_bank.mock_test(db, **body)]
    for _ in range(2):
        response = draw(bank, **body)
        assert response.status_code == 200, response.text
        MockTest.model_validate(response.json())
        assert qids(response) == expected


def test_cached_pool_keeps_empty_hashes_and_excludes_copies_of_filtered_out_questions(bank):
    import database
    import question_bank
    from sqlalchemy import select

    with database.SessionLocal() as db:
        paper = db.scalar(select(database.BankPaper).where(database.BankPaper.slug == "neet-2018"))
        original = db.scalar(select(database.BankQuestion).where(database.BankQuestion.qid == "neet-2018-q001"))
        db.add_all([
            database.BankQuestion(
                paper_id=paper.id, number=number, qid=f"neet-2018-q{number:03d}", subject="Physics",
                section="Physics", chapter="Selective", question_text=f"Selective {number}",
                options=["1", "2", "3", "4"], answer=["A"], image_path=f"question_bank/selective/q{number:03d}.png",
                content_hash=original.content_hash if number == 201 else question_bank.EMPTY_HASH,
                duplicate_of=original.id if number == 201 else None,
            )
            for number in (201, 202, 203)
        ])
        db.commit()
        body = {"blueprint": {"Physics": 2}, "chapters": ["Selective"], "seed": 4,
                "exclude_qids": [original.qid]}
        expected = [q.qid for q in question_bank.mock_test(db, **body)]
        assert set(expected) == {"neet-2018-q202", "neet-2018-q203"}

    for _ in range(2):
        response = draw(bank, **body)
        assert response.status_code == 200, response.text
        assert qids(response) == expected
    only_one = draw(bank, **{**body, "blueprint": {"Physics": 1},
                            "exclude_qids": ["neet-2018-q001", "neet-2018-q202"]})
    assert only_one.status_code == 200, only_one.text
    assert qids(only_one) == ["neet-2018-q203"]


@pytest.mark.parametrize("bulk", [False, True])
def test_bank_commit_invalidates_cached_payload_without_changing_paper_stamp(bank, bulk):
    import database
    from sqlalchemy import func, select, update

    body = {"blueprint": {"Physics": 1}, "seed": 42}
    first = draw(bank, **body)
    assert first.status_code == 200, first.text
    qid = qids(first)[0]
    with database.SessionLocal() as db:
        stamp_query = select(func.count(database.BankPaper.id), func.max(database.BankPaper.created_at))
        before = tuple(db.execute(stamp_query).one())
        changes = {"question_text": "Updated after warming the cache", "answer": ["D"],
                   "solution": "Updated worked solution"}
        if bulk:
            db.execute(update(database.BankQuestion).where(database.BankQuestion.qid == qid).values(**changes))
        else:
            row = db.scalar(select(database.BankQuestion).where(database.BankQuestion.qid == qid))
            for name, value in changes.items():
                setattr(row, name, value)
        db.commit()
        assert tuple(db.execute(stamp_query).one()) == before

    again = draw(bank, **body)
    assert again.status_code == 200, again.text
    assert qids(again) == [qid]
    assert again.json()["questions"][0]["question_text"] == changes["question_text"]
    assert again.json()["answer_key"][qid] == ["D"]
    assert again.json()["solutions"][qid]["text"] == changes["solution"]


def test_external_paper_replacement_invalidates_a_warm_draw(bank):
    import database
    from datetime import timedelta
    from sqlalchemy import delete, func, insert, select

    body = {"blueprint": {"Physics": 1}, "years": (2018, 2018), "seed": 7}
    first = draw(bank, **body)
    assert first.status_code == 200, first.text
    qid = qids(first)[0]
    number = int(qid[-3:])
    engine = database.get_engine()
    with engine.begin() as conn:  # Core writes bypass the local Session invalidation listeners.
        old_id = conn.scalar(select(database.BankPaper.id).where(database.BankPaper.slug == "neet-2018"))
        newest = conn.scalar(select(func.max(database.BankPaper.created_at)))
        conn.execute(delete(database.BankQuestion).where(database.BankQuestion.paper_id == old_id))
        conn.execute(delete(database.BankPaper).where(database.BankPaper.id == old_id))
        conn.execute(insert(database.BankPaper).values(
            id=10000, slug="neet-2018", language="English", title="Externally revised NEET 2018", exam="NEET",
            year=2018, file_sha256="e" * 64, source_name="revised.pdf", created_at=newest + timedelta(seconds=1),
        ))
        conn.execute(insert(database.BankQuestion).values(
            id=20000, paper_id=10000, number=number, qid=qid, subject="Physics", section="Physics",
            question_text="External replacement question", answer=["D"],
            image_path=f"question_bank/revised/q{number:03d}.png", content_hash="external-replacement",
        ))

    again = draw(bank, **body)
    assert again.status_code == 200, again.text
    assert qids(again) == [qid]
    assert again.json()["questions"][0]["question_text"] == "External replacement question"
    assert again.json()["questions"][0]["source"]["title"] == "Externally revised NEET 2018"
    assert again.json()["answer_key"][qid] == ["D"]


def test_cached_payloads_are_independent_mutable_copies(bank):
    import database
    import question_bank
    from copy import deepcopy
    from routers.question_bank_routes import _question_payload

    body = {"blueprint": {"Physics": 25}, "years": (2018, 2018), "seed": 7}
    with database.SessionLocal() as db:
        first = question_bank.mock_test(db, serialize=_question_payload, **body)
        expected = deepcopy(first)
        first[0]["question"]["options"].append("changed option")
        first[0]["question"]["source"]["title"] = "changed source"
        first[0]["answer"].append("changed answer")
        next(item for item in first if item["solution"])["solution"]["text"] = "changed solution"
        assert question_bank.mock_test(db, serialize=_question_payload, **body) == expected


def test_parallel_cached_draws_match_uncached_draws(bank):
    import database
    import question_bank
    from concurrent.futures import ThreadPoolExecutor
    from routers.question_bank_routes import _question_payload

    seeds = [7, 42, 7, 19, 42, 19]
    body = {"blueprint": {"Biology": 12, "Physics": 8}}
    with database.SessionLocal() as db:
        expected = {seed: [q.qid for q in question_bank.mock_test(db, seed=seed, **body)] for seed in set(seeds)}

    def cached_draw(seed):
        with database.SessionLocal() as db:
            payloads = question_bank.mock_test(db, seed=seed, serialize=_question_payload, **body)
            return [item["question"]["qid"] for item in payloads]

    with ThreadPoolExecutor(max_workers=4) as pool:
        actual = list(pool.map(cached_draw, seeds))
    assert actual == [expected[seed] for seed in seeds]


@pytest.mark.parametrize("replacements", [1, 3])
def test_draw_handles_paper_replacement_between_queries(bank, replacements):
    import database
    from sqlalchemy import delete, event, select

    engine = database.get_engine()
    replaced = 0

    def replace_after_pool(_conn, _cursor, sql, *_):
        nonlocal replaced
        if replaced >= replacements or not sql.startswith(
            "SELECT bank_questions.id, bank_questions.section, bank_questions.content_hash"
        ):
            return
        replaced += 1
        with database.SessionLocal() as writer:
            old = writer.scalar(select(database.BankPaper).where(database.BankPaper.slug == "neet-2018"))
            writer.execute(delete(database.BankQuestion).where(database.BankQuestion.paper_id == old.id))
            writer.delete(old)
            writer.flush()
            new = database.BankPaper(id=1000 + replaced, slug="neet-2018", language="English", title="NEET 2018 revised",
                                     exam="NEET", year=2018, file_sha256="r" * 64, source_name="revised.pdf")
            writer.add(new)
            writer.flush()
            writer.add_all([
                database.BankQuestion(id=1000 + replaced * 100 + n, paper_id=new.id, number=n,
                                      qid=f"neet-2018-q{n:03d}", subject="Physics", section="Physics",
                                      question_text=f"Revised question {n}", answer=["A"],
                                      image_path=f"question_bank/revised/q{n:03d}.png", content_hash=f"revised-{n}")
                for n in range(1, 26)
            ])
            writer.commit()

    event.listen(engine, "after_cursor_execute", replace_after_pool)
    try:
        response = draw(bank, blueprint={"Physics": 25}, years=[2018, 2018], seed=7)
    finally:
        event.remove(engine, "after_cursor_execute", replace_after_pool)

    assert replaced == replacements
    if replacements == 3:
        assert response.status_code == 422 and response.json()["code"] == "not_enough_questions", response.text
        assert "changed while drawing" in response.json()["detail"]
        return
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 25
    assert all(q["source"]["title"] == "NEET 2018 revised"
               and q["question_text"] == f"Revised question {q['source']['number']}"
               for q in response.json()["questions"])
    assert response.json()["answer_key"] == {qid: ["A"] for qid in qids(response)}
    with database.SessionLocal() as reader:
        assert reader.scalar(select(database.BankQuestion.question_text).where(
            database.BankQuestion.qid == "neet-2018-q001")) == "Revised question 1"


def test_exclude_qids(bank):
    physics = qids(draw(bank, blueprint={"Physics": 50}))
    response = draw(bank, blueprint={"Physics": 40}, exclude_qids=physics[:10])
    assert response.status_code == 200, response.text
    assert set(qids(response)) == set(physics[10:])
    short = draw(bank, blueprint={"Physics": 40}, exclude_qids=physics[:11])
    assert short.status_code == 422 and short.json()["code"] == "not_enough_questions"
    assert "Physics" in short.json()["detail"]


def test_out_of_syllabus_and_flagged_only_when_asked(bank):
    assert draw(bank, blueprint={"Physics": 51}).json()["code"] == "not_enough_questions"
    response = draw(bank, blueprint={"Physics": 51}, include_out_of_syllabus=True)
    assert response.status_code == 200, response.text
    assert OUT_OF_SYLLABUS in qids(response) and FLAGGED not in qids(response)
    flagged = draw(bank, blueprint={"Physics": 51}, include_flagged=True)
    assert flagged.status_code == 200, flagged.text
    assert FLAGGED in qids(flagged) and OUT_OF_SYLLABUS not in qids(flagged)
    assert flagged.json()["solutions"][FLAGGED]["note"] == "No printed answer."


@pytest.mark.parametrize("body", [
    {"pattern": "jee"},
    {"blueprint": {"Maths": 5}},
    {"blueprint": {"Biology": 5, "Botany": 5}},
    {"blueprint": {"Physics": 0}},
    {"blueprint": {}},
    {"difficulties": ["tricky"]},
    {"years": [2020, 2018]},
    {"years": [2018]},
    {"seed": "abc"},
    {"exclude_qids": "neet-2018-q001"},
    {"include_flagged": "sometimes"},
])
def test_invalid_requests_are_coded(bare_client, forbid_ai, body):
    response = bare_client.post(ROUTE, json=body)
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "invalid_request" and isinstance(response.json()["detail"], str)


def test_malformed_json_is_an_invalid_request(bare_client):
    response = bare_client.post(ROUTE, content=b"{", headers={"Content-Type": "application/json"})
    assert response.status_code == 422 and response.json()["code"] == "invalid_request"


def test_image_route_serves_the_png_cached_as_immutable(bank, png_bytes):
    question = next(q for q in draw(bank, pattern="neet-200").json()["questions"] if q["figure_urls"])
    for url in [question["image_url"], *question["figure_urls"]]:
        response = bank.get(url)
        assert response.status_code == 200, url
        assert response.headers["content-type"] == "image/png"
        assert response.headers["cache-control"] == CACHE
        assert response.content == png_bytes


def test_image_route_serves_nothing_outside_the_bank(bank):
    from config import get_settings

    artifacts = get_settings().artifact_dir
    secret = artifacts / "secret.png"
    secret.write_bytes(b"secret")
    (artifacts / "question_bank" / "neet-2018-en" / "notes.txt").write_text("notes")
    for path in [
        "../secret.png", "%2e%2e/secret.png", "..%2Fsecret.png", "..%5Csecret.png", "neet-2018-en/../../secret.png",
        "%2e%2e%2f%2e%2e%2fsecret.png", secret.as_posix(), "/" + secret.as_posix(), "%2F" + secret.as_posix(),
        "neet-2018-en/notes.txt", "neet-2018-en/q999.png", "neet-2018-en", "",
    ]:
        response = bank.get(IMAGES + path)
        assert response.status_code == 404, path
        assert response.content != b"secret" and "cache-control" not in response.headers, path


def test_image_route_rejects_unc_and_device_paths_before_any_filesystem_call(bank, monkeypatch):
    """On Windows, resolving \\\\host\\share\\x.png opens an SMB (or WebDAV) connection to that host."""
    import pathlib

    touched = []

    def spy(real):
        def call(self, *args, **kwargs):
            if "invalid" in str(self) or "pipe" in str(self):
                touched.append(str(self))
                raise OSError("no network in tests")
            return real(self, *args, **kwargs)

        return call

    for name in ("resolve", "is_file", "exists", "stat"):
        monkeypatch.setattr(pathlib.Path, name, spy(getattr(pathlib.Path, name)))
    for path in [
        "%5C%5Chost.invalid%5Cshare%5Cx.png", "//host.invalid/share/x.png", "%5C%5Chost.invalid@80%5Cdav%5Cx.png",
        "%5C%5C.%5Cpipe%5Cx.png", "neet-2018-en%5Cq001.png", "C:/neet-2018-en/q001.png",
    ]:
        assert bank.get(IMAGES + path).status_code == 404, path
    assert touched == []


def test_chapters_count_the_questions_a_practice_test_can_draw(bank):
    from tests.test_contract import check

    response = bank.get("/api/question-bank/chapters")
    assert response.status_code == 200, response.text
    rows = response.json()
    check(rows, "BankChapter[]", "chapters")
    counts = {(r["section"], r["chapter"]): r["count"] for r in rows}
    # 13 + 13 even questions, 12 + 12 odd; the duplicate counts once; bonus, unanswered,
    # out-of-syllabus and flagged questions cannot be drawn.
    assert counts == {(s, f"{s} {i}"): 26 - 2 * i for s in SECTIONS for i in (0, 1)}
    assert [(r["section"], r["chapter"]) for r in rows] == sorted(counts)
    wider = {(r["section"], r["chapter"]): r["count"]
             for r in bank.get("/api/question-bank/chapters?include_out_of_syllabus=true").json()}
    assert wider[("Physics", "Physics 0")] == 27
    assert draw(bank, blueprint={"Physics": 26}, chapters=["Physics 0"]).status_code == 200
    assert draw(bank, blueprint={"Physics": 27}, chapters=["Physics 0"]).json()["code"] == "not_enough_questions"
