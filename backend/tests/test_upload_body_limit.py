"""Request bodies are bounded before multipart parsing or upload handlers run."""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, File, Form, UploadFile

import main


@pytest.fixture
def body_limit(monkeypatch):
    settings = SimpleNamespace(max_upload_bytes=1024)
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    return 3 * settings.max_upload_bytes + 64 * 1024


def request(app, chunks, headers=()):
    messages = []
    received = []
    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
        "method": "POST", "scheme": "http", "path": "/api/upload",
        "raw_path": b"/api/upload", "query_string": b"", "root_path": "",
        "headers": list(headers), "client": ("127.0.0.1", 1234),
        "server": ("testserver", 80),
    }

    async def receive():
        index = len(received)
        assert index < len(chunks), "the app read beyond the supplied request body"
        received.append(chunks[index])
        return {"type": "http.request", "body": chunks[index], "more_body": index + 1 < len(chunks)}

    async def send(message):
        messages.append(message)

    asyncio.run(app(scope, receive, send))
    return messages, received


def response(messages):
    starts = [message for message in messages if message["type"] == "http.response.start"]
    assert len(starts) == 1
    body = b"".join(message.get("body", b"") for message in messages if message["type"] == "http.response.body")
    return starts[0]["status"], json.loads(body)


def assert_too_large(messages):
    status, body = response(messages)
    assert status == 413
    assert body == {"detail": "Upload body exceeds the size limit.", "code": "too_large"}


@pytest.mark.parametrize("preceding", [[], [(b"content-length", b"1")], [(b"content-length", b"invalid")]])
def test_oversized_content_length_does_not_read_or_call_app(body_limit, preceding):
    calls = []

    async def downstream(scope, receive, send):
        calls.append(scope)
        await receive()

    messages, received = request(
        main.UploadBodyLimitMiddleware(downstream), [b"unread"],
        [*preceding, (b"Content-Length", str(body_limit + 1).encode())],
    )

    assert_too_large(messages)
    assert calls == []
    assert received == []


BOUNDARY = b"upload-body-limit-boundary"
FILE_NAMES = ("file", "rubric_source_file", "rubric_key_file")


def multipart(files, padding=b""):
    parts = []
    for name, content in files.items():
        parts.append(
            b"--" + BOUNDARY + b"\r\n"
            + f'Content-Disposition: form-data; name="{name}"; filename="{name}.bin"\r\n'.encode()
            + b"Content-Type: application/octet-stream\r\n\r\n" + content + b"\r\n"
        )
    parts.append(
        b"--" + BOUNDARY + b'\r\nContent-Disposition: form-data; name="padding"\r\n\r\n'
        + padding + b"\r\n--" + BOUNDARY + b"--\r\n"
    )
    return b"".join(parts)


def multipart_app(calls):
    app = FastAPI()

    @app.post("/api/upload")
    async def upload(
        file: UploadFile = File(...),
        rubric_source_file: UploadFile | None = File(None),
        rubric_key_file: UploadFile | None = File(None),
        padding: str = Form(""),
    ):
        calls.append(True)
        sizes = [len(await value.read()) for value in (file, rubric_source_file, rubric_key_file) if value is not None]
        return {"sizes": sizes, "padding": len(padding)}

    return main.UploadBodyLimitMiddleware(app)


def multipart_headers():
    return [(b"content-type", b"multipart/form-data; boundary=" + BOUNDARY)]


@pytest.mark.parametrize("declared_length", [None, b"1"])
def test_streamed_multipart_stops_at_crossing_chunk(body_limit, declared_length):
    calls = []
    body = multipart({"file": b"x" * body_limit})
    chunks = [body[:body_limit], body[body_limit:body_limit + 1], body[body_limit + 1:]]
    headers = multipart_headers()
    if declared_length is not None:
        headers.append((b"content-length", declared_length))

    messages, received = request(multipart_app(calls), chunks, headers)

    assert_too_large(messages)
    assert calls == []
    assert received == chunks[:2]
    assert chunks[2]


@pytest.mark.parametrize("exact_boundary", [False, True])
def test_three_files_at_per_file_limit_are_accepted(body_limit, exact_boundary):
    calls = []
    files = {name: b"x" * 1024 for name in FILE_NAMES}
    empty_body = multipart(files)
    padding_size = body_limit - len(empty_body) if exact_boundary else 0
    body = multipart(files, b"p" * padding_size)
    if exact_boundary:
        assert len(body) == body_limit
    headers = multipart_headers() + [(b"content-length", str(len(body)).encode())]

    messages, received = request(multipart_app(calls), [body[:1024], body[1024:]], headers)

    assert response(messages) == (200, {"sizes": [1024, 1024, 1024], "padding": padding_size})
    assert calls == [True]
    assert b"".join(received) == body


def test_registered_limiter_returns_cors_headers(client):
    limit = 3 * main.get_settings().max_upload_bytes + 64 * 1024
    result = client.post(
        "/api/upload",
        headers={"Content-Length": str(limit + 1), "Origin": "http://localhost:3000"},
        content=b"unread",
    )

    assert result.status_code == 413
    assert result.json() == {"detail": "Upload body exceeds the size limit.", "code": "too_large"}
    assert result.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_normal_upload_reaches_the_existing_pipeline(client, upload, fake_ai, png_bytes):
    result = upload()

    assert result.status_code == 202, result.text
    assert result.json()["file_size"] == len(png_bytes)
    assert client.get(f"/api/results/{result.json()['id']}").status_code == 200
    assert fake_ai.calls == {"preprocess": 1, "ocr": 1, "evaluation": 1}


@pytest.mark.parametrize("scope_type", ["lifespan", "websocket"])
def test_non_http_scope_passes_through_unchanged(monkeypatch, scope_type):
    def forbidden_settings():
        raise AssertionError("non-HTTP traffic must not evaluate the upload limit")

    monkeypatch.setattr(main, "get_settings", forbidden_settings)
    scope = {"type": scope_type, "headers": [(b"content-length", b"999999999")]}
    calls = []

    async def receive():
        raise AssertionError("the limiter must not read non-HTTP traffic")

    async def send(message):
        raise AssertionError("the limiter must not send a non-HTTP response")

    async def downstream(actual_scope, actual_receive, actual_send):
        calls.append((actual_scope, actual_receive, actual_send))

    asyncio.run(main.UploadBodyLimitMiddleware(downstream)(scope, receive, send))
    assert len(calls) == 1
    assert calls[0][0] is scope
    assert calls[0][1] is receive
    assert calls[0][2] is send
