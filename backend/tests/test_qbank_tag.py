"""qbank_tag.tag_questions against a scripted Claude client (no network)."""
from __future__ import annotations

import json
import re
import sys
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable

import anthropic
import httpx2
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import ai  # noqa: E402
import qbank_tag  # noqa: E402
from ai_schemas import ModelUsage  # noqa: E402
from qbank_tag import TagInput  # noqa: E402
from tests.conftest import use_claude  # noqa: E402

REQUEST = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")


@pytest.fixture(autouse=True)
def tag_env(monkeypatch, no_network_clients):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-qbank-0000")
    monkeypatch.setenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("AI_CHUNK_CONCURRENCY", "3")


class BatchClaude:
    """Thread-safe scripted client: reply(question numbers in the request, attempt) per request."""

    def __init__(self, reply: Callable[[list[int], int], Any]):
        self.reply = reply
        self.calls: list[dict[str, Any]] = []
        self.attempts: dict[tuple[int, ...], int] = {}
        self._lock = threading.Lock()
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        numbers = [int(m.group(1)) for c in kwargs["messages"][0]["content"] if c["type"] == "text"
                   for m in [re.match(r"Question (\d+) \(", c["text"])] if m]
        with self._lock:
            self.calls.append(kwargs)
            attempt = self.attempts[tuple(numbers)] = self.attempts.get(tuple(numbers), 0) + 1
        return self.reply(numbers, attempt)


def _items(numbers) -> list[TagInput]:
    return [TagInput(n, "Physics", f"A block on an inclination  as shown. Q{n}", ["", "", "", ""],
                     f"png-{n}".encode(), n == 2, n == 10) for n in numbers]


def entry(n: int, chapter: str = "Laws of Motion", **over: Any) -> dict[str, Any]:
    return {"number": n, "subject": "Physics", "chapter": chapter, "topic": "Friction on an incline",
            "question_text": f"A block rests on an incline of angle $\\theta$ (Q{n}).",
            "options": ["$g\\sin\\theta$", "$g\\cos\\theta$", "$g\\tan\\theta$", "$g$"],
            "question_format": "single_correct", "difficulty": "medium", **over}


def _reply(entries: list[dict] | None = None, *, stop_reason: str = "end_turn",
           model: str | None = "claude-sonnet-5-5"):
    content = [SimpleNamespace(type="text", text=json.dumps({"questions": entries}))] if entries is not None else []
    return SimpleNamespace(
        content=content, stop_reason=stop_reason,
        stop_details=SimpleNamespace(category="other") if stop_reason == "refusal" else None,
        model=model, usage=SimpleNamespace(input_tokens=6000, output_tokens=1500, iterations=None),
        _request_id="req_tag",
    )


def test_batches_are_tagged_and_chapters_canonicalised(monkeypatch):
    chapters = {1: "laws of motion", 2: "Electrostatic Potential & Capacitance", 3: "Communication Systems",
                5: "communication system", 6: "Electrostatics"}

    def reply(numbers, _attempt):
        rows = [entry(n, chapters.get(n, "Laws of Motion")) for n in numbers]
        # a number outside the batch is ignored; a reply that names no model leaves the requested one
        return _reply(rows + [entry(99)], model=None if 9 in numbers else "claude-sonnet-5-5-20261201")

    fake = use_claude(monkeypatch, BatchClaude(reply))
    usages: list[ModelUsage] = []
    tags, warnings = qbank_tag.tag_questions(_items(range(1, 11)), on_usage=usages.append)

    assert warnings == [] and sorted(tags) == list(range(1, 11))
    assert sorted(len(numbers) for numbers in fake.attempts) == [2, 8]  # TAG_BATCH = 8
    assert tags[1].chapter == "Laws of Motion"  # case-insensitive exact
    assert tags[2].chapter == "Electrostatic Potential and Capacitance"  # close match
    assert tags[3].chapter == tags[5].chapter == "Communication Systems"  # NCERT chapter no longer in the syllabus
    assert tags[6].chapter == "Electrostatics"  # unknown: kept as given
    assert tags[4].options[2] == "$g\\tan\\theta$" and tags[4].question_format == "single_correct"
    assert (tags[1].model, tags[9].model) == ("claude-sonnet-5-5-20261201", "claude-sonnet-5-5")
    assert [u.purpose for u in usages] == ["question_tag", "question_tag"] and all(u.status == "ok" for u in usages)

    request = next(c for c in fake.calls if len(c["messages"][0]["content"]) == 2 * 2 + 1)
    assert request["output_config"]["effort"] == qbank_tag.TAG_EFFORT
    assert "Semiconductor Electronics: Materials, Devices and Simple Circuits" in request["system"]
    assert "Physics: Physical World | Communication Systems" in request["system"]
    content = request["messages"][0]["content"]
    assert content[0]["text"] == (
        "Question 9 (section: Physics). Text layer (maths may be missing): "
        "A block on an inclination as shown. Q9 | Options: (A) (B) (C) (D) | Printed answer: none printed"
    )
    assert content[1]["type"] == "image" and content[1]["source"]["media_type"] == "image/png"
    assert content[2]["text"].startswith("Question 10 (section: Physics, out of syllabus).")
    assert content[-1]["text"].startswith("Catalogue each of these 2 questions (Q9-Q10)")
    first = next(c for c in fake.calls if len(c["messages"][0]["content"]) == 2 * 8 + 1)
    assert first["messages"][0]["content"][2]["text"].startswith("Question 2 (section: Physics, has a figure).")


def test_printed_answers_are_sent_and_solutions_read_back(monkeypatch):
    items = _items([1, 2, 3])
    items[0].key, items[1].key = ["C"], ["A", "D"]

    def reply(numbers, _attempt):
        solved = {"solution": "On the point of slipping $\\mu = \\tan\\theta$, so $a = g\\tan\\theta$. Answer: (C)",
                  "solution_note": ""}
        flagged = {"solution": "Only (A) follows. Answer: (A)", "solution_note": "  The printed key (A), (D)\n is wrong. "}
        return _reply([entry(1, **solved), entry(2, **flagged), entry(3)])  # Q3 without the solution fields

    fake = use_claude(monkeypatch, BatchClaude(reply))
    tags, warnings = qbank_tag.tag_questions(items)

    assert warnings == []
    texts = [c["text"] for c in fake.calls[0]["messages"][0]["content"] if c["type"] == "text"]
    assert [t.rsplit(" | ", 1)[1] for t in texts[:3]] == [
        "Printed answer: C", "Printed answer: A, D", "Printed answer: none printed"]
    system = fake.calls[0]["system"]
    # The printed answer is checked, never presupposed, and only the finished working is kept.
    assert "Solve the question yourself first" in system and "printed answer is correct" not in system
    assert "never bend the physics, chemistry or biology" in system and "no drafts" in system
    schema = json.dumps(fake.calls[0]["output_config"]["format"])
    assert '"solution"' in schema and '"solution_note"' in schema
    assert tags[1].solution.endswith("Answer: (C)") and tags[1].solution_note == ""
    assert tags[2].solution_note == "The printed key (A), (D) is wrong."
    assert (tags[3].solution, tags[3].solution_note) == ("", "")


def test_a_number_the_reply_leaves_out_is_named_in_a_warning(monkeypatch):
    use_claude(monkeypatch, BatchClaude(lambda numbers, _attempt: _reply([entry(n) for n in numbers if n != 3])))
    tags, warnings = qbank_tag.tag_questions(_items(range(1, 6)))
    assert sorted(tags) == [1, 2, 4, 5]
    assert warnings == ["Tagging returned nothing usable for Q3."]


@pytest.mark.parametrize("options", [[], ["one"], ["one", "two", "three"], ["1", "2", "3", "4", "5"]])
def test_incomplete_options_are_unusable_and_named_in_a_warning(monkeypatch, options):
    use_claude(monkeypatch, BatchClaude(lambda numbers, _attempt: _reply([
        entry(1, options=options), entry(2, options=["", "", "", ""]),
    ])))

    tags, warnings = qbank_tag.tag_questions(_items([1, 2]))

    assert list(tags) == [2]
    assert tags[2].options == ["", "", "", ""]
    assert warnings == ["Tagging returned nothing usable for Q1."]


def test_a_failing_batch_is_a_warning_and_the_others_are_kept(monkeypatch):
    monkeypatch.setattr(qbank_tag, "TAG_BATCH", 4)

    def reply(numbers, attempt):
        if numbers[0] == 1:
            return _reply(stop_reason="refusal")
        if numbers[0] == 5 and len(numbers) > 2:
            return _reply([], stop_reason="max_tokens")  # split in half and read again
        if numbers[0] == 9 and attempt == 1:
            raise anthropic.APITimeoutError(request=REQUEST)  # retried once
        return _reply([entry(n) for n in numbers])

    fake = use_claude(monkeypatch, BatchClaude(reply))
    usages: list[ModelUsage] = []
    tags, warnings = qbank_tag.tag_questions(_items(range(1, 13)), on_usage=usages.append)

    assert warnings == ["Tagging failed for Q1-Q4 (declined)."]
    assert sorted(tags) == list(range(5, 13))
    assert sorted(fake.attempts.items()) == [
        ((1, 2, 3, 4), 1), ((5, 6), 1), ((5, 6, 7, 8), 1), ((7, 8), 1), ((9, 10, 11, 12), 2),
    ]
    assert len(usages) == 6 and [u.status for u in usages].count("ok") == 3


def test_a_missing_or_rejected_key_raises(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    with pytest.raises(ai.AIConfigurationError):
        qbank_tag.tag_questions(_items([1]))

    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-qbank-0000")

    def reply(_numbers, _attempt):
        raise anthropic.AuthenticationError("bad key", response=httpx2.Response(401, request=REQUEST), body=None)

    use_claude(monkeypatch, BatchClaude(reply))
    with pytest.raises(ai.AIServiceError) as excinfo:
        qbank_tag.tag_questions(_items(range(1, 4)))
    assert excinfo.value.code == "auth"
