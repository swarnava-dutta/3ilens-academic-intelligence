"""Bounded package sniffing and malformed Word numbering regressions."""
from __future__ import annotations

import io
import tracemalloc
import zipfile

import pytest

import docx_reader

W = docx_reader.W_NS
MANIFEST = (
    f'<Types xmlns="{docx_reader.CT_NS}"><Override PartName="/word/document.xml" '
    f'ContentType="{docx_reader.DOCX_MAIN_TYPE}"/></Types>'
).encode()


def _zip(entries: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return buffer.getvalue()


@pytest.mark.parametrize("limit", ["manifest", "entries", "aggregate"])
def test_package_kind_checks_limits_before_decompression(monkeypatch, limit):
    entries = {"[Content_Types].xml": MANIFEST}
    if limit == "manifest":
        entries["[Content_Types].xml"] += b" " * 4096
        monkeypatch.setattr(docx_reader, "MAX_UNCOMPRESSED", 1024)
    elif limit == "entries":
        entries.update({"one.xml": b"", "two.xml": b""})
        monkeypatch.setattr(docx_reader, "MAX_ENTRIES", 2)
    else:
        entries["extra.xml"] = b"x" * len(MANIFEST)
        monkeypatch.setattr(docx_reader, "MAX_UNCOMPRESSED", 2 * len(MANIFEST) - 1)
    data = _zip(entries)
    if limit == "manifest":
        assert len(data) < 512

    def forbidden_open(*args, **kwargs):
        raise AssertionError("Over-limit packages must be rejected before decompression")

    monkeypatch.setattr(zipfile.ZipFile, "open", forbidden_open)
    assert docx_reader.package_kind(data) == "too_large"


@pytest.mark.parametrize(("extra_bytes", "expected"), [(0, "docx"), (11, "corrupt")])
def test_package_kind_bounds_manifest_read(monkeypatch, extra_bytes, expected):
    data = _zip({"[Content_Types].xml": MANIFEST})
    limit = len(MANIFEST) + 10
    monkeypatch.setattr(docx_reader, "MAX_UNCOMPRESSED", limit)
    reads: list[int] = []

    class ManifestStream(io.BytesIO):
        def read(self, size=-1):
            reads.append(size)
            assert size == limit + 1
            return super().read(size)

    def opened_manifest(*args, **kwargs):
        return ManifestStream(MANIFEST + b" " * extra_bytes)

    monkeypatch.setattr(zipfile.ZipFile, "open", opened_manifest)
    assert docx_reader.package_kind(data) == expected
    assert reads == [limit + 1]


def _numbering(*, extra_definition: str = "", override: str = "") -> str:
    return (
        f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0">'
        '<w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/>'
        '<w:lvlText w:val="%1."/></w:lvl>'
        '<w:lvl w:ilvl="8"><w:start w:val="4"/><w:numFmt w:val="decimal"/>'
        '<w:lvlText w:val="%9."/></w:lvl>'
        f'{extra_definition}</w:abstractNum><w:num w:numId="1">'
        f'<w:abstractNumId w:val="0"/>{override}</w:num></w:numbering>'
    )


def _numbered_docx(paragraphs: list[tuple[str, str | None]], *, numbering: str | None = None) -> bytes:
    body = []
    for text, level in paragraphs:
        ilvl = f'<w:ilvl w:val="{level}"/>' if level is not None else ""
        body.append(
            f'<w:p><w:pPr><w:numPr><w:numId w:val="1"/>{ilvl}</w:numPr></w:pPr>'
            f'<w:r><w:t>{text}</w:t></w:r></w:p>'
        )
    document = f'<w:document xmlns:w="{W}"><w:body>{"".join(body)}</w:body></w:document>'
    return _zip({
        "[Content_Types].xml": MANIFEST,
        "word/document.xml": document.encode(),
        "word/numbering.xml": (numbering or _numbering()).encode(),
    })


@pytest.mark.parametrize("level", ["1000000000", "-1", "9", "invalid"])
def test_numbered_text_ignores_invalid_levels_with_bounded_memory(level):
    data = _numbered_docx([("Answer remains readable", level), ("Next answer", "0")])
    tracemalloc.start()
    try:
        result = docx_reader.numbered_text(data)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert result == "Answer remains readable\n3. Next answer"
    assert peak < 2 * 1024 * 1024


@pytest.mark.parametrize(("level", "start"), [("0", 3), ("8", 4), (None, 3), ("", 3)])
def test_numbered_text_preserves_valid_and_default_levels(level, start):
    data = _numbered_docx([("First answer", level), ("Second answer", level)])
    assert docx_reader.numbered_text(data) == f"{start}. First answer\n{start + 1}. Second answer"


@pytest.mark.parametrize("location", ["definition", "override"])
def test_numbered_text_ignores_malformed_definition_and_override_levels(location):
    if location == "definition":
        numbering = _numbering(extra_definition='<w:lvl w:ilvl="invalid"><w:start w:val="99"/></w:lvl>')
    else:
        numbering = _numbering(
            override='<w:lvlOverride w:ilvl="invalid"><w:startOverride w:val="99"/></w:lvlOverride>'
        )
    data = _numbered_docx([("First answer", "0"), ("Second answer", "0")], numbering=numbering)
    assert docx_reader.numbered_text(data) == "3. First answer\n4. Second answer"
