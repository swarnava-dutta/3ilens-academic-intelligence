"""Question bank tests (API_CONTRACT.md, "Question bank"):

- POST /api/question-bank/tests          -> MockTest: a mock test in an exam pattern (default neet,
                                            180 questions) or a practice test (blueprint), with its
                                            answer key and solutions (a player shown to students
                                            hides both until the test is submitted)
- GET  /api/question-bank/images/{path}  -> a question PNG under artifact_dir/question_bank
- GET  /api/question-bank/chapters       -> BankChapter[]: each section's chapters with how many
                                            questions a practice test can draw from each

The POST draws a seeded random sample from cached canonical pools and validated question payloads,
checking the paper version on each request. Cache misses load the chosen rows; the PNGs were rendered
at ingest time. Every ingest writes its PNGs to a new folder (question_bank.ingest), so a URL never
gets other bytes and the files can be cached for a year as immutable (FileResponse does not
answer If-None-Match, so a short max-age would mean full re-downloads).
"""
from __future__ import annotations

import random
import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from fastapi.exceptions import RequestValidationError, ResponseValidationError
from fastapi.responses import FileResponse
from fastapi.routing import APIRoute
from pydantic import TypeAdapter, ValidationError
from pydantic_core import to_json
from sqlalchemy.orm import Session

import question_bank
from config import get_settings
from database import BankQuestion, get_db
from errors import ApiError
from schemas import BankChapter, MockQuestion, MockSolution, MockTest, MockTestInput

IMAGE_PREFIX = "/api/question-bank/images/"
CACHE_FOREVER = {"Cache-Control": "public, max-age=31536000, immutable"}
# The stored layout, '<paper folder>/q001.png' or '.../q001-fig1.png', checked before any filesystem
# call: a UNC, device or drive path never reaches Path.resolve / is_file.
IMAGE_PATH = re.compile(r"[a-z0-9_-]+/q\d{3}(?:-fig\d+)?\.png")


class _InvalidRequestRoute(APIRoute):
    """A body that fails validation (bad JSON included) answers 422 {detail, code: invalid_request}."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError as exc:
                parts = [
                    f"{'.'.join(str(p) for p in err['loc'][1:]) or 'body'}: {err['msg']}" for err in exc.errors()[:3]
                ]
                raise ApiError(422, "Invalid test request - " + "; ".join(parts), "invalid_request") from exc

        return route


router = APIRouter(tags=["Question bank"], route_class=_InvalidRequestRoute)
DbSession = Annotated[Session, Depends(get_db)]


def _image_url(path: str) -> str:
    return IMAGE_PREFIX + path.removeprefix(question_bank.BANK_DIR + "/")


def _question(q: BankQuestion) -> dict[str, Any]:
    return {
        "qid": q.qid, "section": q.section, "chapter": q.chapter, "topic": q.topic, "difficulty": q.difficulty,
        "question_format": q.question_format, "question_text": q.question_text, "options": q.options,
        "image_url": _image_url(q.image_path),
        "figure_urls": [_image_url(path) for path in q.figure_paths],
        "figure_slots": q.figure_slots or [],
        "answer_type": q.answer_type or "single",
        "ai_generated": q.ai_generated or [],
        "ai_model": q.ai_model,
        "source": {"paper": q.paper.slug, "title": q.paper.title, "year": q.paper.year, "number": q.number},
    }


_ANSWER = TypeAdapter(list[str])


def _question_payload(q: BankQuestion) -> dict[str, Any]:
    solution = {
        "text": q.solution, "note": q.solution_note or "", "ai_generated": True, "ai_model": q.ai_model,
    } if q.solution else None
    try:
        return {
            "question": MockQuestion.model_validate(_question(q)).model_dump(mode="json"),
            "answer": _ANSWER.validate_python(q.answer),
            "solution": MockSolution.model_validate(solution).model_dump(mode="json") if solution else None,
        }
    except ValidationError as exc:
        raise ResponseValidationError(exc.errors()) from exc


def create_test(body: MockTestInput, db: DbSession) -> dict[str, Any]:
    """A random test from the stored past-paper MCQs, in blueprint order. No AI call, no PDF work.
    422 invalid_request (bad pattern, section or range); 422 not_enough_questions."""
    seed = body.seed if body.seed is not None else random.SystemRandom().randrange(2**31)
    try:
        questions = question_bank.mock_test(
            db, pattern=body.pattern, blueprint=body.blueprint, seed=seed, years=body.years,
            chapters=body.chapters, difficulties=body.difficulties, exclude_qids=body.exclude_qids,
            include_out_of_syllabus=body.include_out_of_syllabus, include_flagged=body.include_flagged,
            serialize=_question_payload,
        )
    except question_bank.NotEnoughQuestions as exc:
        raise ApiError(422, f"Not enough questions in the bank: {exc}.", "not_enough_questions") from exc
    except ValueError as exc:  # unknown pattern or section, Biology with Botany or Zoology, reversed years
        raise ApiError(422, f"Invalid test request - {exc}.", "invalid_request") from exc
    return {
        "seed": seed, "pattern": body.pattern, "blueprint": body.blueprint or question_bank.PATTERNS[body.pattern],
        "total": len(questions), "questions": [q["question"] for q in questions],
        "answer_key": {q["question"]["qid"]: q["answer"] for q in questions},
        "solutions": {
            q["question"]["qid"]: q["solution"] for q in questions if q["solution"]
        },
    }


@router.post("/api/question-bank/tests", response_model=MockTest, name="create_test")
def _create_test_response(body: MockTestInput, db: DbSession) -> Response:
    return Response(content=to_json(create_test(body, db)), media_type="application/json")


@router.get(
    "/api/question-bank/images/{path:path}",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}, 404: {"description": "No such question image (image_not_found)"}},
)
def question_image(path: str) -> FileResponse:
    """A question or figure PNG. Only stored PNG names (IMAGE_PATH) inside artifact_dir/question_bank
    are served; anything else, traversal attempts included, is a 404."""
    file = get_settings().artifact_dir / question_bank.BANK_DIR / path
    if not IMAGE_PATH.fullmatch(path) or not file.is_file():
        raise ApiError(404, "Question image not found.", "image_not_found")
    return FileResponse(file, media_type="image/png", headers=CACHE_FOREVER)


@router.get("/api/question-bank/chapters", response_model=list[BankChapter])
def bank_chapters(db: DbSession, include_out_of_syllabus: bool = False) -> list[dict[str, Any]]:
    """Chapters for the test builder's picker, by section, with the questions each can supply."""
    return question_bank.chapters(db, include_out_of_syllabus=include_out_of_syllabus)
