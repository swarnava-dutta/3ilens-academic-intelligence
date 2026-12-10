"""Saved tests (routers/test_routes.py, practice_tests.py) on the question-bank fixture of
test_question_bank_api: create and reload, assignments, PDFs, and online attempts that are scored and
then graded into the reports by the pipeline with no AI call (the AI entry points stay forbidden)."""
from __future__ import annotations

import pymupdf
import pytest

import ai
from tests.test_question_bank_api import answer, bank  # noqa: F401 - the bank fixture
from tests.test_contract import check_interface

OPEN, RUN_EVALUATION = pymupdf.open, ai.run_evaluation  # before bank / forbid_ai replace them
MULTIPLE_KEY = ["A", "D"]


def student_headers(name="Asha", key="asha", batch_id=1):
    from config import get_settings
    from urllib.parse import quote

    return {"X-3iLens-Internal-Token": get_settings().internal_api_token, "X-3iLens-Student-Key": key,
            "X-3iLens-Student-Name": quote(name), "X-3iLens-Student-Batch": str(batch_id)}


def approve(api, test_id):
    response = api.post(f"/api/tests/{test_id}/approve", json={"reviewer_name": "Teacher"})
    assert response.status_code == 200, response.text
    check_interface(response.json(), "TestSummary")


def start(api, test_id, assignment_id, token, headers, roll_no=None):
    response = api.post(f"/api/tests/{test_id}/attempts/start", headers=headers,
                        json={"assignment_id": assignment_id, "attempt_token": token, "roll_no": roll_no})
    assert response.status_code == 200, response.text
    check_interface(response.json(), "AttemptStart")
    return response.json()


@pytest.fixture
def api(bank, monkeypatch):  # noqa: F811
    """The bank plus the saved-test routes. Multiple-answer questions (Q2 of each paper) are keyed
    A and D; Q1's option B is a figure with no text. PDFs may be written and run_evaluation (no call
    for an all-MCQ key) may run; every other AI entry point is still forbidden."""
    import database
    import main
    from routers import test_routes

    monkeypatch.setattr(pymupdf, "open", OPEN)
    monkeypatch.setattr(ai, "run_evaluation", RUN_EVALUATION)
    with database.SessionLocal() as db:
        for q in db.query(database.BankQuestion).filter_by(answer_type="multiple"):
            q.answer = MULTIPLE_KEY
        for q in db.query(database.BankQuestion).filter_by(number=1):
            q.options = ["1", "", "3", "4"]
        db.commit()
    routes = list(main.app.router.routes)
    if not any(getattr(route, "path", None) == "/api/tests" for route in routes):
        main.app.include_router(test_routes.router)
    yield bank
    main.app.router.routes[:] = routes
    main.app.openapi_schema = None


def key_of(qid: str, answer_type: str) -> list[str]:
    return MULTIPLE_KEY if answer_type == "multiple" else answer(qid)


def wrong_of(key: list[str]) -> list[str]:
    return [next(letter for letter in "ABCD" if letter not in key)]


def test_a_saved_test_reloads_with_the_same_questions_in_the_same_order(api):
    created = api.post("/api/tests?include_key=true", json={"title": "  Mock   01 ", "seed": 7})
    assert created.status_code == 200, created.text
    data = created.json()
    check_interface(data, "TestOut")
    assert (data["title"], data["kind"], data["pattern"], data["seed"], data["total"], data["duration_min"]) == (
        "Mock 01", "mock", "neet", 7, 180, 180,
    )
    assert data["blueprint"] == {"Physics": 45, "Chemistry": 45, "Botany": 45, "Zoology": 45}
    drawn = api.post("/api/question-bank/tests", json={"seed": 7}).json()
    assert data["questions"] == drawn["questions"] and data["answer_key"] == drawn["answer_key"]
    assert data["solutions"] == drawn["solutions"]

    again = api.get(f"/api/tests/{data['id']}?include_key=true").json()
    assert again == data
    student = api.get(f"/api/tests/{data['id']}", params={"for": "student"}).json()
    assert "answer_key" not in student and "solutions" not in student
    assert student["questions"] == data["questions"]

    import database

    with database.SessionLocal() as db:
        row = db.get(database.PracticeTest, data["id"])
        assert row.qids == [q["qid"] for q in data["questions"]]
        assert row.filters == {"chapters": None, "difficulties": None, "years": None,
                               "include_out_of_syllabus": False, "include_flagged": False}
    listed = api.get("/api/tests").json()
    assert [(t["id"], t["title"], t["kind"], t["total"], t["assignments"]) for t in listed] == [
        (data["id"], "Mock 01", "mock", 180, []),
    ]


def test_a_practice_test_keeps_its_blueprint_and_filters(api):
    created = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 10}, "chapters": ["Physics 0"]})
    assert created.status_code == 200, created.text
    data = created.json()
    assert (data["title"], data["kind"], data["pattern"], data["total"], data["duration_min"]) == (
        "Practice test", "practice", None, 10, 15,
    )
    assert {(q["section"], q["chapter"]) for q in data["questions"]} == {("Physics", "Physics 0")}
    assert api.get(f"/api/tests/{data['id']}").json()["questions"] == data["questions"]


@pytest.mark.parametrize(("body", "status", "code"), [
    ({"blueprint": {"Physics": 201}}, 422, "invalid_request"),        # more than one answer key holds
    ({"blueprint": {"Physics": 60}}, 422, "not_enough_questions"),
    ({"pattern": "jee"}, 422, "invalid_request"),
    ({"title": 5}, 422, "invalid_request"),
])
def test_a_test_that_cannot_be_drawn_is_not_saved(api, body, status, code):
    response = api.post("/api/tests?include_key=true", json=body)
    assert (response.status_code, response.json()["code"]) == (status, code), response.text
    assert api.get("/api/tests").json() == []


def test_unknown_tests_are_404(api):
    for path in ("", "/paper.pdf", "/key.pdf", "/assignments", "/attempts"):
        response = api.get(f"/api/tests/99{path}")
        assert (response.status_code, response.json()["code"]) == (404, "unknown_test")


def test_a_test_is_assigned_to_batches_with_a_date(api):
    import database

    with database.SessionLocal() as db:
        other = database.Batch(name="NEET-B", exam_type="Mock-08", institution_id=1)
        db.add(other)
        db.commit()
        other_id = other.id
    test_id = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 5}}).json()["id"]
    approve(api, test_id)
    first = api.post(f"/api/tests/{test_id}/assignments", json={"batch_id": 1, "due_date": "2026-12-20"})
    assert first.status_code == 200, first.text
    assert first.json() == {"id": first.json()["id"], "test_id": test_id, "batch_id": 1, "batch_name": "NEET-A",
                            "target": "batch", "student_emails": [],
                            "due_date": "2026-12-20", "delivery_mode": "online", "max_attempts": 1,
                            "duration_min": None, "result_visibility": "after_release", "started": 0,
                            "submitted": 0, "expired": 0, "printed_sheets": 0,
                            "eligible": 0, "not_started": []}
    check_interface(first.json(), "AssignmentOut")
    api.post(f"/api/tests/{test_id}/assignments", json={"batch_id": other_id, "due_date": "2026-12-15"})
    duplicate = api.post(f"/api/tests/{test_id}/assignments", json={"batch_id": 1, "due_date": "2026-12-27"})
    assert (duplicate.status_code, duplicate.json()["code"]) == (409, "already_assigned")
    moved = api.patch(f"/api/tests/{test_id}/assignments/{first.json()['id']}", json={"due_date": "2026-12-27"})
    assert moved.json()["id"] == first.json()["id"]  # one assignment per batch: the date moves
    listed = api.get(f"/api/tests/{test_id}/assignments").json()
    assert [(a["batch_name"], a["due_date"]) for a in listed] == [("NEET-B", "2026-12-15"), ("NEET-A", "2026-12-27")]
    assert api.get("/api/tests").json()[0]["assignments"] == listed
    for body, code in (({"batch_id": 99, "due_date": "2026-12-20"}, "unknown_batch"),
                       ({"batch_id": 1, "due_date": "20-12-2026"}, "invalid_request")):
        response = api.post(f"/api/tests/{test_id}/assignments", json=body)
        assert (response.status_code, response.json()["code"]) == (422, code)


def test_the_pdfs_are_the_paper_and_a_key_the_upload_flow_reads(api):
    import answer_keys

    data = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 12, "Chemistry": 8}, "seed": 3}).json()
    paper = api.get(f"/api/tests/{data['id']}/paper.pdf")
    assert paper.status_code == 200 and paper.headers["content-type"] == "application/pdf"
    assert paper.content.startswith(b"%PDF") and 'filename="practice-test-' in paper.headers["content-disposition"]
    key = api.get(f"/api/tests/{data['id']}/key.pdf")
    assert key.status_code == 200 and key.content.startswith(b"%PDF")
    parsed, _warnings = answer_keys.parse_text("\n".join(answer_keys._pdf_page_texts(key.content)))
    expected = {n: data["answer_key"][q["qid"]] for n, q in enumerate(data["questions"], start=1)}
    assert parsed == {n: k[0] for n, k in expected.items() if len(k) == 1}  # several accepted: a warning


def test_the_pdfs_get_the_questions_in_test_order(api, monkeypatch):
    import qp_pdf

    calls = {}
    monkeypatch.setattr(qp_pdf, "paper_pdf", lambda title, rows, **kw: calls.setdefault("paper", (title, rows, kw)) and b"%PDF-paper")
    monkeypatch.setattr(qp_pdf, "key_pdf", lambda title, entries, **kw: calls.setdefault("key", (title, entries, kw)) and b"%PDF-key")
    data = api.post("/api/tests?include_key=true", json={"title": "Unit 4", "blueprint": {"Physics": 3, "Zoology": 2}}).json()
    assert api.get(f"/api/tests/{data['id']}/paper.pdf").content == b"%PDF-paper"
    assert api.get(f"/api/tests/{data['id']}/key.pdf").content == b"%PDF-key"
    title, rows, kw = calls["paper"]
    assert (title, [q.qid for q in rows], kw) == (
        "Unit 4", [q["qid"] for q in data["questions"]], {"duration_min": 8, "code": str(data["id"]),
                                                               "version": data["content_version"]},
    )
    assert calls["key"] == ("Unit 4", [
        (n, data["answer_key"][q["qid"]], q["section"]) for n, q in enumerate(data["questions"], start=1)
    ], {"code": str(data["id"]), "version": data["content_version"]})


def _answers(questions: list[dict]) -> tuple[dict[str, list[str]], dict[str, int]]:
    """Every 4th question right, the next wrong, the next blank, the next right; the two multiple-
    answer questions right with one accepted option and wrong with both options."""
    answers, multiple = {}, 0
    tally = {"correct": 0, "wrong": 0, "blank": 0}
    for i, q in enumerate(questions):
        key = key_of(q["qid"], q["answer_type"])
        if q["answer_type"] == "multiple":
            answers[q["qid"]] = key[:1] if multiple == 0 else key
            tally["correct" if multiple == 0 else "wrong"] += 1
            multiple += 1
            continue
        outcome = ("correct", "wrong", "blank", "correct")[i % 4]
        tally[outcome] += 1
        if outcome != "blank":
            answers[q["qid"]] = key if outcome == "correct" else wrong_of(key)
    assert multiple == 2
    return answers, tally


def test_an_online_attempt_is_scored_and_graded_into_the_reports_with_no_ai_call(api, forbid_ai):
    import database

    data = api.post("/api/tests?include_key=true", json={"title": "Full mock 3", "pattern": "neet-200"}).json()
    assert data["total"] == 200  # the whole pool: both multiple-answer questions
    approve(api, data["id"])
    assignment = api.post(f"/api/tests/{data['id']}/assignments", json={"batch_id": 1, "due_date": "2026-12-20",
                                                                                "result_visibility": "immediate"})
    headers = student_headers("Asha Rao", "N-17")
    session = start(api, data["id"], assignment.json()["id"], "full-mock", headers, "n-17")
    answers, tally = _answers(data["questions"])
    response = api.post(f"/api/tests/{data['id']}/attempts?include_key=true", headers=headers, json={
        "assignment_id": assignment.json()["id"], "student_name": " Asha  Rao ", "roll_no": "n-17",
        "answers": answers, "started_at": "2026-12-08T09:00:00Z", "attempt_token": session["attempt_token"],
    })
    assert response.status_code == 200, response.text
    out = response.json()
    score = 4 * tally["correct"] - tally["wrong"]
    assert (out["score"], out["max_score"], out["correct"], out["wrong"], out["blank"]) == (
        score, 800, tally["correct"], tally["wrong"], tally["blank"],
    )
    assert sum(s["score"] for s in out["per_section"].values()) == score
    assert set(out["per_section"]) == {"Physics", "Chemistry", "Botany", "Zoology"}
    assert out["answer_key"] == data["answer_key"] and out["solutions"] == {}

    # The background run has graded the filed sheet: the report has the attempt's marks.
    result = api.get(f"/api/results/{out['submission_id']}")
    assert result.status_code == 200, result.text
    report = result.json()
    assert (report["total_score"], report["total_marks"]) == (score, 800)
    assert not forbid_ai
    with database.SessionLocal() as db:
        sub = db.get(database.StudentSubmission, out["submission_id"])
        assert (sub.student_name, sub.student_ref, sub.batch_id, sub.status) == ("Asha Rao", "N-17", 1, "COMPLETED")
        assert sub.mime_type == "application/pdf" and sub.file_hash and sub.page_count == 5
        assert db.query(database.ModelInvocation).count() == 0
        attempt = db.get(database.TestAttempt, out["id"])
        assert (attempt.roll_no, attempt.answers, attempt.submission_id) == (None, answers, sub.id)
        rubric_id = sub.rubric_id
    sheet = "\n".join(page.get_text() for page in pymupdf.open(sub.file_path))
    assert "Online test: Full mock 3" in sheet and "Roll no: n-17" not in sheet

    # A second attempt is filed under the same answer key: one sitting in Cohort.
    again = api.post(f"/api/tests/{data['id']}/attempts", json={"student_name": "Ben", "answers": {}}).json()
    assert (again["score"], again["blank"]) == (0, 200)
    with database.SessionLocal() as db:
        second = db.get(database.StudentSubmission, again["submission_id"])
        assert (second.rubric_id, second.status, second.batch_id) == (rubric_id, "COMPLETED", 1)
    rows = api.get(f"/api/tests/{data['id']}/attempts").json()
    assert [(r["student_name"], r["score"], r["assignment_id"]) for r in rows] == [
        ("Ben", 0, None), ("Asha Rao", score, assignment.json()["id"]),
    ]


@pytest.mark.parametrize(("change", "code"), [
    ({"answers": {"nope-q001": ["A"]}}, "invalid_request"),
    ({"answers": "first:E"}, "invalid_request"),
    ({"answers": "first:AB"}, "invalid_request"),
    ({"student_name": "  "}, "invalid_student_name"),
    ({"roll_no": "12;34"}, "invalid_request"),
    ({"assignment_id": 99}, "unknown_assignment"),
])
def test_a_bad_attempt_is_refused_and_nothing_is_filed(api, change, code):
    import database

    data = api.post("/api/tests?include_key=true", json={"blueprint": {"Chemistry": 5}}).json()
    single = data["questions"][0]["qid"]
    if isinstance(change.get("answers"), str):
        change = {"answers": {single: list(change["answers"].split(":")[1])}}
    response = api.post(f"/api/tests/{data['id']}/attempts", json={"student_name": "Asha", **change})
    assert (response.status_code, response.json()["code"]) == (422, code), response.text
    with database.SessionLocal() as db:
        assert db.query(database.TestAttempt).count() == 0 and db.query(database.StudentSubmission).count() == 0


def test_attempts_that_arrive_together_share_one_answer_key(api, monkeypatch):
    import time
    from concurrent.futures import ThreadPoolExecutor

    import database
    import rubric_store

    create = rubric_store.create_rubric

    def slow_create(*args, **kwargs):  # widens the look-up-to-insert window two attempts could race in
        time.sleep(0.3)
        return create(*args, **kwargs)

    monkeypatch.setattr(rubric_store, "create_rubric", slow_create)
    data = api.post("/api/tests?include_key=true", json={"blueprint": {"Botany": 5}}).json()

    def submit(i: int) -> int:
        return api.post(f"/api/tests/{data['id']}/attempts", json={"student_name": f"Student {i}"}).status_code

    with ThreadPoolExecutor(6) as pool:
        assert list(pool.map(submit, range(6))) == [200] * 6
    with database.SessionLocal() as db:
        assert db.query(database.Rubric).count() == 1
        assert {s.status for s in db.query(database.StudentSubmission)} == {"COMPLETED"}


def test_an_unassigned_attempt_goes_to_the_batch_of_the_students_last_sheet(api):
    import database

    with database.SessionLocal() as db:
        other = database.Batch(name="NEET-B", exam_type="Mock-08", institution_id=1)
        db.add(other)
        db.commit()
        other_id = other.id
    test_id = api.post("/api/tests?include_key=true", json={"blueprint": {"Zoology": 5}}).json()["id"]
    approve(api, test_id)
    assignment = api.post(f"/api/tests/{test_id}/assignments", json={"batch_id": other_id, "due_date": "2026-12-20"})
    student = {"student_name": "Asha", "roll_no": "7"}
    headers = student_headers("Asha", "7", other_id)
    start(api, test_id, assignment.json()["id"], "last-batch", headers, "7")
    first = api.post(f"/api/tests/{test_id}/attempts", headers=headers,
                     json={**student, "assignment_id": assignment.json()["id"], "attempt_token": "last-batch"})
    practice = api.post(f"/api/tests/{test_id}/attempts", json=student)
    stranger = api.post(f"/api/tests/{test_id}/attempts", json={"student_name": "Ben"})
    with database.SessionLocal() as db:
        assert [db.get(database.StudentSubmission, r.json()["submission_id"]).batch_id
                for r in (first, practice, stranger)] == [other_id, other_id, 1]


@pytest.mark.parametrize(("chosen", "marks"), [([], 0), (["A"], 4), (["D"], 4), (["A", "D"], -1), (["B"], -1)])
@pytest.mark.parametrize("answer_type", ["single", "multiple"])
def test_accepted_alternatives_score_the_same_online_and_in_reports(api, chosen, marks, answer_type):
    import database

    with database.SessionLocal() as db:
        for q in db.query(database.BankQuestion).filter_by(section="Physics"):
            q.answer_type, q.answer = answer_type, ["A", "D"]
        db.commit()
    test = api.post("/api/tests?include_key=true", json={"blueprint": {"Physics": 1}}).json()
    qid = test["questions"][0]["qid"]
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha", "answers": {qid: chosen}})
    assert response.status_code == 200, response.text
    out = response.json()
    assert out["score"] == marks
    report = api.get(f"/api/results/{out['submission_id']}").json()
    assert report["total_score"] == marks
    with database.SessionLocal() as db:
        sub = db.get(database.StudentSubmission, out["submission_id"])
        rubric = db.get(database.Rubric, sub.rubric_id).content["questions"][0]
        assert rubric["accepted_options"] == ["A", "D"] and len(rubric["options"]) == 4


@pytest.mark.parametrize("chosen", [[], ["B"], ["A", "D"]])
def test_bonus_questions_award_full_marks_online_and_in_reports(api, chosen):
    import database

    test = api.post("/api/tests", json={"blueprint": {"Physics": 1}}).json()
    qid = test["questions"][0]["qid"]
    with database.SessionLocal() as db:
        db.query(database.BankQuestion).filter_by(qid=qid).one().bonus = True
        db.get(database.PracticeTest, test["id"]).content_snapshot = None
        db.get(database.PracticeTest, test["id"]).content_hash = None
        db.commit()
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha", "answers": {qid: chosen}})
    assert response.status_code == 200, response.text
    out = response.json()
    assert out["score"] == 4
    assert api.get(f"/api/results/{out['submission_id']}").json()["total_score"] == 4
    with pymupdf.open(stream=api.get(f"/api/tests/{test['id']}/key.pdf").content) as doc:
        assert "1. Bonus" in doc[0].get_text()


def test_keys_require_opt_in_and_are_unavailable_to_student_requests(api):
    created = api.post("/api/tests?for=student&include_key=true", json={"blueprint": {"Chemistry": 1}}).json()
    assert "answer_key" not in created and "solutions" not in created
    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    assert "answer_key" not in test and "solutions" not in test
    path = f"/api/tests/{test['id']}"
    staff = api.get(path, params={"include_key": "true"}).json()
    assert staff["answer_key"] and staff["solutions"]
    for params in ({}, {"include_key": "false"}, {"for": "student"}, {"for": "student", "include_key": "true"}):
        out = api.get(path, params=params).json()
        assert "answer_key" not in out and "solutions" not in out
        assert out["questions"] == staff["questions"]
    assert api.get(path + "/key.pdf").status_code == 200
    assert api.get(path + "/key.pdf", params={"for": "student"}).status_code == 403
    body = {"student_name": "Asha", "attempt_token": "key-visibility"}
    out = api.post(path + "/attempts", json=body).json()
    assert out["answer_key"] == out["solutions"] == {}
    staff_attempt = api.post(path + "/attempts", params={"include_key": "true"}, json=body).json()
    assert staff_attempt["answer_key"] == staff["answer_key"]
    student_attempt = api.post(path + "/attempts", params={"include_key": "true", "for": "student"}, json=body).json()
    assert student_attempt["answer_key"] == student_attempt["solutions"] == {}


@pytest.mark.parametrize("failure", ["directory", "write"])
def test_transcript_failure_rolls_back_attempt_and_removes_files(api, monkeypatch, failure):
    from pathlib import Path

    import database
    import pipeline
    from config import get_settings

    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    settings = get_settings()
    mkdir, write = Path.mkdir, Path.write_text

    def fail_mkdir(path, *args, **kwargs):
        if path.parent == settings.artifact_dir and path.name.isdecimal():
            raise OSError("Transcript directory unavailable")
        return mkdir(path, *args, **kwargs)

    def fail_write(path, *args, **kwargs):
        if path.name == pipeline.OCR_FILE:
            with database.SessionLocal() as db:
                assert db.query(database.StudentSubmission).count() == 0
            write(path, "partial", encoding="utf-8")
            raise OSError("Transcript write failed")
        return write(path, *args, **kwargs)

    monkeypatch.setattr(Path, "mkdir" if failure == "directory" else "write_text",
                        fail_mkdir if failure == "directory" else fail_write)
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha"})
    assert response.status_code == 500
    with database.SessionLocal() as db:
        assert db.query(database.TestAttempt).count() == db.query(database.StudentSubmission).count() == 0
    assert not list(settings.upload_dir.rglob("*.pdf"))
    assert not [p for p in settings.artifact_dir.iterdir() if p.name.isdecimal()]


@pytest.mark.parametrize("concurrent", [False, True])
def test_attempt_tokens_reuse_one_attempt_submission_and_background_run(api, monkeypatch, concurrent):
    from concurrent.futures import ThreadPoolExecutor
    import threading

    import database
    import pipeline
    import practice_tests

    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    calls, process = [], pipeline.process_submission

    def counted(*args, **kwargs):
        calls.append(args[0])
        return process(*args, **kwargs)

    monkeypatch.setattr(pipeline, "process_submission", counted)
    body = {"student_name": "Asha", "roll_no": "7", "attempt_token": "retry-token"}
    path = f"/api/tests/{test['id']}/attempts"
    if concurrent:
        barrier = threading.Barrier(2)
        scalar = database.Session.scalar
        local = threading.local()

        def after_lookup(db, statement, *args, **kwargs):
            result = scalar(db, statement, *args, **kwargs)
            if result is None and "test_attempts.attempt_token" in str(statement) and not getattr(local, "waited", False):
                local.waited = True
                barrier.wait(timeout=10)
            return result

        monkeypatch.setattr(database.Session, "scalar", after_lookup)
        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(lambda _: api.post(path, json=body), range(2)))
    else:
        responses = [api.post(path, json=body), api.post(path, json=body)]
    assert [r.status_code for r in responses] == [200, 200], [r.text for r in responses]
    assert responses[0].json() == responses[1].json()
    with database.SessionLocal() as db:
        assert db.query(database.TestAttempt).count() == db.query(database.StudentSubmission).count() == 1
        assert db.query(database.TestAttempt).one().attempt_token == body["attempt_token"]
    assert calls == [responses[0].json()["submission_id"]]
    assert len(list(practice_tests.get_settings().upload_dir.rglob("*.pdf"))) == 1


@pytest.mark.parametrize("token", ["x" * 65, 42])
def test_invalid_attempt_tokens_are_refused(api, token):
    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha", "attempt_token": token})
    assert response.status_code == 422 and response.json()["code"] == "invalid_request"
    assert api.get(f"/api/tests/{test['id']}/attempts").json() == []


@pytest.mark.parametrize("options", [[], ["one"], ["one", ""], ["one", "two", "three"]])
def test_incomplete_option_text_keeps_four_labels_and_can_be_submitted(api, options):
    import database

    with database.SessionLocal() as db:
        for q in db.query(database.BankQuestion).filter_by(section="Chemistry"):
            q.options, q.answer = options, ["D"]
        db.commit()
    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    expected = options + [""] * (4 - len(options))
    assert test["questions"][0]["options"] == expected
    assert api.get(f"/api/tests/{test['id']}").json()["questions"][0]["options"] == expected
    qid = test["questions"][0]["qid"]
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha", "answers": {qid: ["D"]}})
    assert response.status_code == 200, response.text
    assert response.json()["score"] == 4
    assert api.get(f"/api/results/{response.json()['submission_id']}").json()["total_score"] == 4


@pytest.mark.parametrize("count", [5, 6])
def test_more_than_four_options_are_rejected_before_saving(api, count):
    import database

    with database.SessionLocal() as db:
        for q in db.query(database.BankQuestion).filter_by(section="Chemistry"):
            q.options, q.answer_type, q.answer = ["text"] * count, "multiple", ["A", "D"]
        db.commit()
    response = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}})
    assert response.status_code == 422 and response.json()["code"] == "invalid_request"
    assert "more than 4 options" in response.json()["detail"]
    assert api.get("/api/tests").json() == []


def test_identical_saved_tests_have_separate_rubrics_and_cohort_sittings(api):
    import database

    tests = [api.post("/api/tests", json={"blueprint": {"Chemistry": 1}, "seed": 7}).json() for _ in range(2)]
    assert tests[0]["questions"] == tests[1]["questions"]
    submissions = []
    for test, due in zip(tests, ["2026-12-10", "2026-12-20"]):
        approve(api, test["id"])
        assignment = api.post(f"/api/tests/{test['id']}/assignments", json={"batch_id": 1, "due_date": due}).json()
        headers = student_headers("Asha", "7")
        start(api, test["id"], assignment["id"], "sitting", headers, "7")
        out = api.post(f"/api/tests/{test['id']}/attempts", headers=headers, json={
            "student_name": "Asha", "roll_no": "7", "assignment_id": assignment["id"],
            "attempt_token": "sitting",
            "answers": {q["qid"]: ["A"] for q in test["questions"]},
        }).json()
        submissions.append(out["submission_id"])
    with database.SessionLocal() as db:
        rubric_ids = [db.get(database.StudentSubmission, sid).rubric_id for sid in submissions]
        assert len(set(rubric_ids)) == 2
        for test, rid in zip(tests, rubric_ids):
            assert f"(test {test['id']})" in db.get(database.Rubric, rid).name
    sittings = api.get("/api/cohort/sittings", params={"batch_id": 1}).json()
    assert len(sittings) == 2
    assert {s["test_id"] for s in sittings} == set(rubric_ids)


@pytest.mark.parametrize("letter", ["AB", "BC", "CD", "ABC", "", " "])
def test_each_answer_option_must_be_one_allowed_letter(api, letter):
    import database

    test = api.post("/api/tests", json={"blueprint": {"Chemistry": 1}}).json()
    qid = test["questions"][0]["qid"]
    response = api.post(f"/api/tests/{test['id']}/attempts", json={"student_name": "Asha", "answers": {qid: [letter]}})
    assert response.status_code == 422 and response.json()["code"] == "invalid_request"
    with database.SessionLocal() as db:
        assert db.query(database.TestAttempt).count() == db.query(database.StudentSubmission).count() == 0


def test_students_own_tests_stay_off_the_institute_list(api):
    from tests.test_contract import check, check_interface

    staff = api.post("/api/tests", json={"title": "Weekly 1", "blueprint": {"Physics": 5}})
    own = api.post("/api/tests", json={"blueprint": {"Physics": 5}, "origin": "student", "student_key": "asha-rao"})
    other = api.post("/api/tests", json={"blueprint": {"Physics": 5}, "origin": "student", "student_key": "ben"})
    assert all(r.status_code == 200 for r in (staff, own, other)), own.text
    check_interface(staff.json(), "TestOut")
    keyless = api.post("/api/tests", json={"blueprint": {"Physics": 5}, "origin": "student"})
    assert (keyless.status_code, keyless.json()["code"]) == (422, "invalid_request")

    everything = api.get("/api/tests").json()
    check(everything, "TestSummary[]", "tests")
    assert [t["id"] for t in everything] == [other.json()["id"], own.json()["id"], staff.json()["id"]]
    assert [(t["id"], t["origin"], t["student_key"]) for t in api.get("/api/tests?origin=staff").json()] == [
        (staff.json()["id"], "staff", None),
    ]
    mine = api.get("/api/tests", params={"origin": "student", "student_key": "asha-rao"}).json()
    assert [(t["id"], t["origin"], t["student_key"]) for t in mine] == [(own.json()["id"], "student", "asha-rao")]


def test_assignments_list_each_test_due_with_the_students_latest_attempt(api):
    from tests.test_contract import check

    import database

    with database.SessionLocal() as db:
        other = database.Batch(name="NEET-B", exam_type="Mock-08", institution_id=1)
        db.add(other)
        db.commit()
        other_id = other.id
    late = api.post("/api/tests", json={"title": "Late", "blueprint": {"Zoology": 5}}).json()["id"]
    soon = api.post("/api/tests", json={"title": "Soon", "blueprint": {"Physics": 5}}).json()["id"]
    approve(api, late)
    approve(api, soon)
    a_late = api.post(f"/api/tests/{late}/assignments", json={"batch_id": 1, "due_date": "2026-12-27"}).json()
    a_soon = api.post(f"/api/tests/{soon}/assignments", json={"batch_id": 1, "due_date": "2026-12-20", "max_attempts": 2}).json()
    api.post(f"/api/tests/{soon}/assignments", json={"batch_id": other_id, "due_date": "2026-12-10"})
    headers = student_headers("Asha Rao", "asha-rao")
    for token in ("first", "second"):
        start(api, soon, a_soon["id"], token, headers)
        again = api.post(f"/api/tests/{soon}/attempts", headers=headers,
                         json={"student_name": "Asha Rao", "assignment_id": a_soon["id"], "attempt_token": token})
    ben = student_headers("Ben", "ben")
    start(api, late, a_late["id"], "ben", ben)
    api.post(f"/api/tests/{late}/attempts", headers=ben,
             json={"student_name": "Ben", "assignment_id": a_late["id"], "attempt_token": "ben"})

    rows = api.get("/api/assignments", params={"batch_id": 1, "student_key": "asha-rao"}).json()
    check(rows, "AssignedTest[]", "assignments")
    assert [(r["assignment_id"], r["title"], r["due_date"], r["batch_name"], r["total"], r["duration_min"])
            for r in rows] == [(a_soon["id"], "Soon", "2026-12-20", "NEET-A", 5, 8),
                               (a_late["id"], "Late", "2026-12-27", "NEET-A", 5, 8)]
    assert rows[0]["attempt"]["id"] == again.json()["id"]  # the latest of the student's attempts
    assert rows[0]["attempt"]["submission_id"] == again.json()["submission_id"]
    assert rows[1]["attempt"] is None  # Ben's attempt is not hers
    assert [r["batch_name"] for r in api.get("/api/assignments").json()] == ["NEET-B", "NEET-A", "NEET-A"]
    assert all(r["attempt"] is None for r in api.get("/api/assignments?batch_id=1").json())


def test_an_online_attempt_report_names_the_saved_tests_key_not_a_drafted_one(api):
    """The report's key reference says the key is the saved test's (bank answers): the report never
    calls it drafted from the paper. A key that graded online attempts before the column existed is
    marked on start-up (database._mark_test_keys)."""
    import database

    test_id = api.post("/api/tests", json={"blueprint": {"Physics": 5}}).json()["id"]
    out = api.post(f"/api/tests/{test_id}/attempts", json={"student_name": "Asha", "answers": {}}).json()
    report = api.get(f"/api/results/{out['submission_id']}").json()
    assert (report["rubric"]["source"], report["rubric"]["status"]) == ("saved_test", "AUTHOR_DRAFT")
    with database.SessionLocal() as db:
        rubric = db.get(database.Rubric, report["rubric"]["id"])
        rubric.source = None
        db.commit()
    database.init_db()
    assert api.get(f"/api/results/{out['submission_id']}").json()["rubric"]["source"] == "saved_test"


def test_a_students_own_practice_is_never_the_staff_pages_latest_or_previous_test(api):
    """A practice test the student generated (origin student) is their practice, not an assessment:
    the roster keeps the institute's test as latest, and the practice is never a pair's previous test."""
    import database
    import sittings

    staff = api.post("/api/tests", json={"blueprint": {"Physics": 10}}).json()["id"]
    drill_a = api.post("/api/tests", json={"blueprint": {"Physics": 10}, "origin": "student", "student_key": "asha"}).json()["id"]
    drill_b = api.post("/api/tests", json={"blueprint": {"Physics": 10}, "origin": "student", "student_key": "asha"}).json()["id"]
    sheets = [api.post(f"/api/tests/{t}/attempts", json={"student_name": "Asha", "answers": {
                  q["qid"]: ["A"] for q in api.get(f"/api/tests/{t}").json()["questions"]}}).json()["submission_id"]
              for t in (staff, drill_a, drill_b)]
    with database.SessionLocal() as db:
        assert sittings.self_practice_ids(db) >= {sheets[1], sheets[2]} and sheets[0] not in sittings.self_practice_ids(db)
        subs = [db.get(database.StudentSubmission, i) for i in sheets]
        assert sittings.history(db, subs[2:]) == []
        assert sittings.history(db, subs) == [subs[0]]
        latest = sittings.latest_per_student(subs, sittings.self_practice_ids(db))
        assert [s.id for s in latest] == [sheets[0]]
    row = next(r for r in api.get("/api/students/roster").json()["rows"] if r["student_ref"] == "asha")
    assert row["latest"]["submission_id"] == sheets[0]
