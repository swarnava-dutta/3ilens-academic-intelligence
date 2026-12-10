"""A report needs the questions: a key without question text or chapters whose sheet gave chapters for
fewer than half of its questions is held as questions_missing (never scored). Uploading the question
paper (staff, or the student's own sheet) is answered at once; the queued run reads each question's
chapter from the paper and re-grades the sheet from its stored reading, or holds it again."""
from __future__ import annotations

import json

import anthropic
import pytest

import pipeline
from tests.conftest import PagedClaude, use_claude
from tests.test_answer_review import viewer_headers
from tests.test_contract import check_interface
from tests.test_mcq_marks import KEY_ONLY, REQUEST, RUBRIC, _reply

PHYSICS, CHEMISTRY, BIOLOGY = "Laws of Motion", "Hydrocarbons", "Evolution"
ALL_CHAPTERS = {n: PHYSICS if n <= 4 else CHEMISTRY if n <= 8 else BIOLOGY for n in range(1, 13)}


@pytest.fixture
def claude(monkeypatch, client, fake_ai, ai_ready):
    """The marks reader on a scripted Claude client: every request reads all 12 questions as marked
    "2"; `chapters` is what the next request reports per question (none until a test sets it)."""
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-questions-missing")

    def reply(_pages, _attempt):
        return _reply({
            "paper_code": "",
            "questions": [{"question": n, "stem": "", "chapter": fake.chapters.get(n, ""), "marked": "2",
                           "confidence": 0.95, "page": 1} for n in range(1, 13)],
            "page_assessments": [{"page": 1, "legibility_confidence": 0.9}],
        })

    fake = use_claude(monkeypatch, PagedClaude(reply))
    fake.chapters = {}
    return fake


def submission(client, sub):
    return client.get(f"/api/results/{sub['id']}").json()["submission"]


def held_sheet(client, upload):
    sub = upload(filename="aipmt_sheet.png", rubric_json=json.dumps(KEY_ONLY)).json()
    body = client.get(f"/api/results/{sub['id']}").json()
    assert body["submission"]["status"] == "HUMAN_REVIEW_REQUIRED", body
    return sub


def test_the_rule():
    assert pipeline.questions_missing(KEY_ONLY, None) and pipeline.questions_missing(KEY_ONLY, {})
    assert pipeline.questions_missing(KEY_ONLY, {n: ALL_CHAPTERS[n] for n in range(1, 6)})       # 5 of 12
    assert not pipeline.questions_missing(KEY_ONLY, {n: ALL_CHAPTERS[n] for n in range(1, 7)})   # 6 of 12
    assert not pipeline.questions_missing(KEY_ONLY, {str(n): name for n, name in ALL_CHAPTERS.items()})
    assert not pipeline.questions_missing(RUBRIC, {})  # the key has question text
    chaptered = {**KEY_ONLY, "questions": [{**q, "chapter": PHYSICS} for q in KEY_ONLY["questions"]]}
    assert not pipeline.questions_missing(chaptered, {})
    topical = {**KEY_ONLY, "questions": [{**q, "topic": "Kinematics"} for q in KEY_ONLY["questions"]]}
    assert not pipeline.questions_missing(topical, {})  # a topic other than the subject names the area
    by_subject = {**KEY_ONLY, "questions": [{**q, "topic": q.get("subject") or "General"} for q in KEY_ONLY["questions"]]}
    assert pipeline.questions_missing(by_subject, {})  # a topic that only repeats the subject does not


def test_a_key_only_sheet_read_without_chapters_is_held_unscored(client, upload, claude, fake_ai):
    sub = held_sheet(client, upload)
    body = client.get(f"/api/results/{sub['id']}").json()
    held = body["submission"]
    assert held["review_reason"] == "questions_missing" and held["error_message"] == pipeline.QUESTIONS_MISSING_MESSAGE
    assert body.get("total_score") is None and fake_ai.calls["evaluation"] == 0
    assert pipeline.QUESTIONS_MISSING_MESSAGE in [e["message"] for e in body["processing_log"]]
    assert len(claude.calls) == 1


@pytest.mark.parametrize(("read", "held"), [(5, True), (6, False)])
def test_chapters_from_the_sheet_for_half_the_questions_are_enough(client, upload, claude, read, held):
    claude.chapters = {n: ALL_CHAPTERS[n] for n in range(1, read + 1)}
    sub = upload(filename="aipmt_sheet.png", rubric_json=json.dumps(KEY_ONLY)).json()
    status = submission(client, sub)
    assert status["status"] == ("HUMAN_REVIEW_REQUIRED" if held else "COMPLETED")
    assert status["review_reason"] == ("questions_missing" if held else None)


def test_the_transcription_reader_holds_a_key_only_sheet_too(client, upload, fake_ai, make_pdf):
    """A short PDF is read as handwriting (ai.run_ocr, faked: no chapters)."""
    sub = upload(filename="typed.pdf", content=make_pdf(1), rubric_json=json.dumps(KEY_ONLY)).json()
    status = submission(client, sub)
    assert fake_ai.calls["ocr"] == 1 and fake_ai.calls["evaluation"] == 0
    assert status["status"] == "HUMAN_REVIEW_REQUIRED" and status["review_reason"] == "questions_missing"


def test_a_key_with_chapters_or_question_text_is_not_held(client, upload, fake_ai, make_pdf):
    chaptered = {**KEY_ONLY, "questions": [{**q, "chapter": ALL_CHAPTERS[q["question"]]} for q in KEY_ONLY["questions"]]}
    sub = upload(filename="typed.pdf", content=make_pdf(1), rubric_json=json.dumps(chaptered)).json()
    assert submission(client, sub)["status"] == "COMPLETED"
    sub = upload(filename="typed.pdf", content=make_pdf(1), rubric_json=json.dumps(RUBRIC)).json()
    assert submission(client, sub)["status"] == "COMPLETED"


def test_a_held_sheet_cannot_be_approved_without_its_questions(client, upload, claude):
    sub = held_sheet(client, upload)
    response = client.post(f"/api/submissions/{sub['id']}/review", json={"action": "approve", "reviewer": "Dr Test"})
    assert response.status_code == 409 and response.json()["code"] == "questions_missing"
    assert response.json()["detail"].startswith("No questions were found in the answer key or on the answer sheet.")


def test_the_question_paper_regrades_the_sheet_by_chapter(client, upload, claude, fake_ai, make_pdf, tmp_path):
    sub = held_sheet(client, upload)
    claude.chapters = ALL_CHAPTERS
    response = client.post(f"/api/submissions/{sub['id']}/question-paper",
                           files={"file": ("aipmt_paper.pdf", make_pdf(2), "application/pdf")})
    assert response.status_code == 202, response.text
    check_interface(response.json(), "Submission")
    assert response.json()["status"] == "PENDING"  # answered before the paper is read

    body = client.get(f"/api/results/{sub['id']}").json()
    assert body["submission"]["status"] == "COMPLETED" and body["submission"]["review_reason"] is None
    assert {(t["topic"], tuple(t["questions"])) for t in body["topic_mastery"]} == {
        (PHYSICS, (1, 2, 3, 4)), (CHEMISTRY, (5, 6, 7, 8)), (BIOLOGY, (9, 10, 11, 12))}
    assert len(claude.calls) == 2 and fake_ai.calls["preprocess"] == 2  # the sheet once, the paper once
    folder = tmp_path / "artifacts" / str(sub["id"])
    ocr = json.loads((folder / pipeline.OCR_FILE).read_text(encoding="utf-8"))
    assert ocr["question_chapters"] == {str(n): name for n, name in ALL_CHAPTERS.items()}
    assert len(ocr["answers"]) == 12  # the stored reading of the answer sheet is kept
    assert (folder / "question_paper" / "question_paper.pdf").is_file()
    log = [e["message"] for e in body["processing_log"]]
    assert any(m.startswith("Question paper aipmt_paper.pdf (PDF, 2 pages) received - queued") for m in log)
    assert "Question paper: chapters read for 12 of 12 questions." in log

    again = client.post(f"/api/submissions/{sub['id']}/question-paper",
                        files={"file": ("aipmt_paper.pdf", make_pdf(1), "application/pdf")})
    assert again.status_code == 409 and again.json()["code"] == "not_waiting_for_questions"


def test_a_paper_without_chapters_holds_the_sheet_again(client, upload, claude, fake_ai, make_pdf):
    sub = held_sheet(client, upload)
    claude.chapters = {1: PHYSICS}
    response = client.post(f"/api/submissions/{sub['id']}/question-paper",
                           files={"file": ("cover_page.pdf", make_pdf(1), "application/pdf")})
    assert response.status_code == 202, response.text
    body = client.get(f"/api/results/{sub['id']}").json()
    status = body["submission"]
    assert status["status"] == "HUMAN_REVIEW_REQUIRED" and status["review_reason"] == "questions_missing"
    assert status["error_message"] == pipeline.QUESTION_PAPER_UNREAD_MESSAGE == (
        "No questions could be read from that question paper - upload the full question paper (PDF, Word or a "
        "clear photo).")
    assert pipeline.QUESTION_PAPER_UNREAD_MESSAGE in [e["message"] for e in body["processing_log"]]
    assert fake_ai.calls["evaluation"] == 0


def test_retry_reads_the_saved_paper_after_its_read_failed(client, upload, claude, fake_ai, make_pdf, tmp_path):
    """A provider error while the paper is read fails the run; Retry reads the saved paper (no second upload)."""
    sub = held_sheet(client, upload)
    read = claude.reply

    def timeout(_pages, _attempt):
        raise anthropic.APITimeoutError(request=REQUEST)

    claude.reply, claude.chapters = timeout, ALL_CHAPTERS
    response = client.post(f"/api/submissions/{sub['id']}/question-paper",
                           files={"file": ("aipmt_paper.pdf", make_pdf(2), "application/pdf")})
    assert response.status_code == 202, response.text
    assert submission(client, sub)["status"] == "FAILED"
    paper_dir = tmp_path / "artifacts" / str(sub["id"]) / pipeline.QUESTION_PAPER
    assert [p.name for p in paper_dir.iterdir()] == ["question_paper.pdf"]  # no page images left behind

    claude.reply = read
    assert client.post(f"/api/submissions/{sub['id']}/retry").status_code == 202
    body = client.get(f"/api/results/{sub['id']}").json()
    assert body["submission"]["status"] == "COMPLETED" and body["submission"]["review_reason"] is None
    assert {t["topic"] for t in body["topic_mastery"]} == {PHYSICS, CHEMISTRY, BIOLOGY}
    assert "Question paper: chapters read for 12 of 12 questions." in [e["message"] for e in body["processing_log"]]
    assert fake_ai.calls["preprocess"] == 3  # the sheet once, the paper twice
    assert [p.name for p in paper_dir.iterdir()] == ["question_paper.pdf"]


def test_a_student_uploads_the_paper_of_their_own_sheet_only(client, upload, claude, make_pdf, db_session):
    sub = held_sheet(client, upload)
    url = f"/api/me/submissions/{sub['id']}/question-paper"
    headers = viewer_headers(sub, db_session)
    paper = {"file": ("paper.pdf", make_pdf(1), "application/pdf")}
    other = client.post(url, headers={**headers, "X-3iLens-Student-Key": "someone-else"}, files=paper)
    assert other.status_code == 404 and other.json()["code"] == "unknown_submission"
    claude.chapters = ALL_CHAPTERS
    response = client.post(url, headers=headers, files={"file": ("paper.pdf", make_pdf(1), "application/pdf")})
    assert response.status_code == 202, response.text
    assert submission(client, sub)["status"] == "COMPLETED"


def test_only_a_sheet_waiting_for_its_questions_takes_a_paper(client, upload, fake_ai, make_pdf, ai_ready):
    sub = upload().json()  # the Genetics key has question text: graded
    response = client.post(f"/api/submissions/{sub['id']}/question-paper",
                           files={"file": ("paper.pdf", make_pdf(1), "application/pdf")})
    assert response.status_code == 409 and response.json()["code"] == "not_waiting_for_questions"
