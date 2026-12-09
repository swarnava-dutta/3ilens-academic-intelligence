"""Trusted student identity passed by the web server."""
from __future__ import annotations

import hmac
from dataclasses import dataclass
from urllib.parse import unquote

from fastapi import Request

import hashing
from config import get_settings
from errors import ApiError

INTERNAL_TOKEN_HEADER = "X-3iLens-Internal-Token"
STUDENT_KEY_HEADER = "X-3iLens-Student-Key"
STUDENT_NAME_HEADER = "X-3iLens-Student-Name"
STUDENT_BATCH_HEADER = "X-3iLens-Student-Batch"
STUDENT_DEMO_HEADER = "X-3iLens-Student-Demo"
STUDENT_EMAIL_HEADER = "X-3iLens-Student-Email"


@dataclass(frozen=True)
class StudentViewer:
    student_key: str
    name: str
    batch_id: int | None
    is_demo: bool
    email: str | None = None


def student_viewer(request: Request) -> StudentViewer:
    token = request.headers.get(INTERNAL_TOKEN_HEADER)
    if token is None or not hmac.compare_digest(
        token.encode("utf-8"), get_settings().internal_api_token.encode("utf-8")
    ):
        raise ApiError(401, "Internal access is required.", "internal_only")
    key = request.headers.get(STUDENT_KEY_HEADER, "").strip()
    if not key:
        raise ApiError(422, "Student identity is required.", "invalid_viewer")
    batch = request.headers.get(STUDENT_BATCH_HEADER)
    demo = request.headers.get(STUDENT_DEMO_HEADER, "0")
    try:
        batch_id = int(batch) if batch is not None else None
        name = unquote(request.headers.get(STUDENT_NAME_HEADER, ""), errors="strict")
        raw = request.headers.get(STUDENT_EMAIL_HEADER)
        email = hashing.normalize_email(unquote(raw, errors="strict")) if raw is not None else None
        if raw is not None and email is None:
            raise ValueError("Invalid student email")
    except (ValueError, UnicodeError):
        raise ApiError(422, "Student identity is invalid.", "invalid_viewer") from None
    if demo not in ("0", "1"):
        raise ApiError(422, "Student identity is invalid.", "invalid_viewer")
    return StudentViewer(key, name, batch_id, demo == "1", email)


def optional_student_viewer(request: Request) -> StudentViewer | None:
    if INTERNAL_TOKEN_HEADER not in request.headers:
        return None
    return student_viewer(request)


def validate_upload_identity(
    viewer: StudentViewer, *, student_name: str | None, roll_no: str | None,
    batch_id: str | None, origin: str | None,
) -> None:
    """Reject supplied identity fields that conflict with the signed session."""
    from hashing import student_ref_for

    mismatch = student_name is not None and " ".join(student_name.split()) != " ".join(viewer.name.split())
    if roll_no is not None and roll_no.strip():
        mismatch = mismatch or student_ref_for(viewer.name, roll_no) != viewer.student_key
    if batch_id is not None:
        try:
            mismatch = mismatch or int(batch_id) != viewer.batch_id
        except ValueError:
            mismatch = True
    mismatch = mismatch or (origin is not None and origin != "student")
    if mismatch:
        raise ApiError(422, "Upload identity must match your session.", "student_mismatch")
