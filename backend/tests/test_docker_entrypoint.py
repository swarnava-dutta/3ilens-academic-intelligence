"""Container startup tests use only temporary databases and files."""
from __future__ import annotations

import importlib.util
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

import pytest

HOST_ROOT = r"H:\3ilens"


@pytest.fixture
def entrypoint():
    path = Path(__file__).resolve().parents[2] / "docker" / "backend-entrypoint.py"
    spec = importlib.util.spec_from_file_location("backend_entrypoint", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_import_includes_pending_wal_without_changing_seed(entrypoint, tmp_path):
    seed_dir = tmp_path / "seed"
    seed_dir.mkdir()
    seed_db = seed_dir / "3ilens.db"
    data_db = tmp_path / "data" / "3ilens.db"
    with closing(sqlite3.connect(seed_db)) as host:
        assert host.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
        host.execute("PRAGMA wal_autocheckpoint=0")
        host.execute("CREATE TABLE documents (id INTEGER PRIMARY KEY, path TEXT)")
        host.commit()
        host.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        host.execute("INSERT INTO documents VALUES (1, ?)", (r"H:\3ilens\uploads\x_y.pdf",))
        host.commit()
        assert Path(str(seed_db) + "-wal").stat().st_size > 32
        with closing(sqlite3.connect(seed_db.as_uri() + "?immutable=1", uri=True)) as base:
            assert base.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0
        before = {path.name: path.read_bytes() for path in seed_dir.iterdir()}

        assert entrypoint.import_host_db(seed_dir, data_db, HOST_ROOT) is True

        assert {path.name: path.read_bytes() for path in seed_dir.iterdir()} == before
        with closing(sqlite3.connect(data_db)) as imported:
            assert imported.execute("SELECT * FROM documents").fetchall() == [(1, "/app/uploads/x_y.pdf")]


@pytest.mark.parametrize(("original", "expected"), [
    (r"H:\3ilens\uploads\x_y.pdf", "/app/uploads/x_y.pdf"),
    (r"h:\3ILENS\artifacts\a\b.png", "/app/artifacts/a/b.png"),
    ("H:/3ilens/uploads/x_y.pdf", "/app/uploads/x_y.pdf"),
    (r"H:/3ilens\uploads/x_y.pdf", "/app/uploads/x_y.pdf"),
    (HOST_ROOT, "/app"),
    (json.dumps(r"H:\3ilens\artifacts\a\b.png"), '"/app/artifacts/a/b.png"'),
    (
        r'{ "path" : "H:\\3ilens\\artifacts\\a\\b.png", "note": "keep \\ and \u00e9" }',
        r'{ "path" : "/app/artifacts/a/b.png", "note": "keep \\ and \u00e9" }',
    ),
    (
        r'{"files":["h:/3ILENS/uploads/a.pdf",{"path":"H:\\3ilens\\artifacts\\\u00e9.png"}]}',
        r'{"files":["/app/uploads/a.pdf",{"path":"/app/artifacts/\u00e9.png"}]}',
    ),
    (
        r'"H:\u005c3ilens\u005cuploads\u005cx_y.pdf"',
        '"/app/uploads/x_y.pdf"',
    ),
])
def test_rewrites_plain_and_json_paths(entrypoint, tmp_path, original, expected):
    with closing(sqlite3.connect(tmp_path / "paths.db")) as conn:
        conn.execute("CREATE TABLE documents (value TEXT)")
        conn.execute("INSERT INTO documents VALUES (?)", (original,))
        conn.commit()
        assert entrypoint.rewrite_host_paths(conn, HOST_ROOT + "\\") == 1
        assert conn.execute("SELECT value FROM documents").fetchone()[0] == expected
        if original.startswith(('"', "{")):
            json.loads(expected)


def test_other_text_and_nontext_values_are_untouched(entrypoint, tmp_path):
    values = [
        "normal text with accents é and whitespace\n",
        r"H:\3ilens-other\uploads\a.pdf",
        r"H:\3ilens2\uploads\a.pdf",
        r"C:\3ilens\uploads\a.pdf",
        r"See H:\3ilens\uploads\a.pdf",
        r'{ "note": "See H:\\3ilens\\uploads\\a.pdf", "value": "\u00e9" }',
        "/app/uploads/a.pdf",
        "",
        None,
        b"H:\\3ilens\\uploads\\a.pdf",
    ]
    with closing(sqlite3.connect(tmp_path / "untouched.db")) as conn:
        conn.execute("CREATE TABLE notes (value TEXT)")
        conn.executemany("INSERT INTO notes VALUES (?)", [(value,) for value in values])
        conn.commit()
        assert entrypoint.rewrite_host_paths(conn, HOST_ROOT) == 0
        assert [row[0] for row in conn.execute("SELECT value FROM notes")] == values


def test_scans_all_tables_and_text_storage_types(entrypoint, tmp_path):
    with closing(sqlite3.connect(tmp_path / "columns.db")) as conn:
        conn.execute('CREATE TABLE "table with spaces" (id INTEGER PRIMARY KEY, "a""path" VARCHAR, payload JSON, count INTEGER)')
        conn.execute('INSERT INTO "table with spaces" VALUES (1, ?, ?, 42)', (
            r"H:\3ilens\uploads\a.pdf", json.dumps({"path": r"H:\3ilens\artifacts\b.png"}),
        ))
        conn.execute("CREATE TABLE keyed (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID")
        conn.execute("INSERT INTO keyed VALUES ('note', ?)", (r"H:\3ilens\uploads\c.pdf",))
        conn.commit()
        assert entrypoint.rewrite_host_paths(conn, HOST_ROOT) == 3
        assert conn.execute('SELECT * FROM "table with spaces"').fetchone() == (
            1, "/app/uploads/a.pdf", '{"path": "/app/artifacts/b.png"}', 42,
        )
        assert conn.execute("SELECT * FROM keyed").fetchone() == ("note", "/app/uploads/c.pdf")


def test_rewrite_rolls_back_all_columns_on_failure(entrypoint, tmp_path):
    with closing(sqlite3.connect(tmp_path / "rollback.db")) as conn:
        conn.execute("CREATE TABLE paths (first TEXT, second TEXT)")
        original = (r"H:\3ilens\uploads\a.pdf", r"H:\3ilens\artifacts\b.png")
        conn.execute("INSERT INTO paths VALUES (?, ?)", original)
        conn.execute("CREATE TRIGGER reject_second BEFORE UPDATE OF second ON paths BEGIN SELECT RAISE(ABORT, 'reject rewrite'); END")
        conn.commit()
        with pytest.raises(sqlite3.IntegrityError, match="reject rewrite"):
            entrypoint.rewrite_host_paths(conn, HOST_ROOT)
        assert conn.execute("SELECT * FROM paths").fetchone() == original


def test_missing_seed_starts_empty(entrypoint, tmp_path, capsys):
    seed_dir = tmp_path / "missing-seed"
    data_db = tmp_path / "data" / "3ilens.db"
    assert entrypoint.import_host_db(seed_dir, data_db, HOST_ROOT) is False
    assert not seed_dir.exists()
    assert data_db.is_file()
    with closing(sqlite3.connect(data_db)) as conn:
        assert conn.execute("SELECT name FROM sqlite_master").fetchall() == []
    assert capsys.readouterr().out == "Starting with a fresh database.\n"


def test_existing_database_is_not_imported_or_rewritten(entrypoint, tmp_path, capsys):
    seed_dir = tmp_path / "seed"
    seed_dir.mkdir()
    data_db = tmp_path / "3ilens.db"
    with closing(sqlite3.connect(data_db)) as conn:
        conn.execute("CREATE TABLE paths (value TEXT)")
        conn.execute("INSERT INTO paths VALUES (?)", (r"H:\3ilens\uploads\keep.pdf",))
        conn.commit()
    before = data_db.read_bytes()
    (seed_dir / "3ilens.db").write_bytes(b"invalid seed should never be opened")
    assert entrypoint.import_host_db(seed_dir, data_db, HOST_ROOT) is False
    assert data_db.read_bytes() == before
    assert capsys.readouterr().out == "Using existing container database.\n"


def test_import_without_root_warns_and_preserves_paths(entrypoint, tmp_path, capsys):
    seed_dir = tmp_path / "seed"
    seed_dir.mkdir()
    with closing(sqlite3.connect(seed_dir / "3ilens.db")) as conn:
        conn.execute("CREATE TABLE paths (value TEXT)")
        conn.execute("INSERT INTO paths VALUES (?)", (r"H:\3ilens\uploads\keep.pdf",))
        conn.commit()
    data_db = tmp_path / "data" / "3ilens.db"
    assert entrypoint.import_host_db(seed_dir, data_db, None) is True
    with closing(sqlite3.connect(data_db)) as conn:
        assert conn.execute("SELECT value FROM paths").fetchone()[0] == r"H:\3ilens\uploads\keep.pdf"
    output = capsys.readouterr().out
    assert "Warning: HOST_REPO_ROOT is unset" in output
    assert "Imported host database." in output


def test_failed_import_does_not_leave_a_database(entrypoint, tmp_path, monkeypatch):
    seed_dir = tmp_path / "seed"
    seed_dir.mkdir()
    with closing(sqlite3.connect(seed_dir / "3ilens.db")) as conn:
        conn.execute("CREATE TABLE paths (value TEXT)")
        conn.commit()

    def fail_rewrite(*_args):
        raise sqlite3.OperationalError("rewrite failed")

    monkeypatch.setattr(entrypoint, "rewrite_host_paths", fail_rewrite)
    data_db = tmp_path / "data" / "3ilens.db"
    with pytest.raises(sqlite3.OperationalError, match="rewrite failed"):
        entrypoint.import_host_db(seed_dir, data_db, HOST_ROOT)
    assert list(data_db.parent.iterdir()) == []


def test_compose_llm_values_survive_project_config(entrypoint, tmp_path, monkeypatch):
    import config
    from dotenv import dotenv_values, load_dotenv

    values = {
        "ANTHROPIC_API_KEY": "test-only-token",
        "OPENAI_API_KEY": "test-only-token-with-${UNRELATED}-and-\\-and-\n",
        "OPEN_API_BASE_URL": "https://example.invalid/api",
    }
    for name, value in values.items():
        monkeypatch.setenv(name, value)
    entrypoint.preserve_project_env(tmp_path)
    env_file = tmp_path / ".env"
    contents = env_file.read_text(encoding="utf-8")
    for name, value in values.items():
        assert f"{name}=${{{name}}}\n" in contents
        assert value not in contents
    monkeypatch.setattr(config, "ENV_FILE", env_file)
    monkeypatch.setattr(config, "dotenv_values", dotenv_values)
    monkeypatch.setattr(config, "load_dotenv", load_dotenv)
    config._load_project_env()
    assert {name: entrypoint.os.environ.get(name) for name in values} == values


@pytest.mark.parametrize("port", [None, "8123"])
def test_startup_seeds_then_execs_one_uvicorn_worker(entrypoint, tmp_path, monkeypatch, port):
    backend_dir = tmp_path / "backend"
    backend_dir.mkdir()
    monkeypatch.setattr(entrypoint, "BACKEND_DIR", backend_dir)
    monkeypatch.setattr(entrypoint, "DATA_DB", tmp_path / "data" / "3ilens.db")
    monkeypatch.setattr(entrypoint, "SEED_DIR", tmp_path / "missing-seed")
    monkeypatch.setenv("WEB_CONCURRENCY", "4")
    monkeypatch.setenv("UVICORN_WORKERS", "8")
    if port is None:
        monkeypatch.delenv("PORT", raising=False)
    else:
        monkeypatch.setenv("PORT", port)
    calls = []

    def run_seed(command, **kwargs):
        calls.append((command, kwargs))
        return SimpleNamespace(returncode=0, stdout="seed data", stderr="")

    class ReplacedProcess(Exception):
        pass

    def exec_uvicorn(program, arguments):
        assert len(calls) == 1
        assert entrypoint.os.getcwd() == str(backend_dir)
        assert program == "uvicorn"
        assert arguments == ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", port or "8000"]
        assert entrypoint.os.environ["WEB_CONCURRENCY"] == "1"
        assert entrypoint.os.environ["UVICORN_WORKERS"] == "1"
        raise ReplacedProcess

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(entrypoint.subprocess, "run", run_seed)
    monkeypatch.setattr(entrypoint.os, "execvp", exec_uvicorn)
    with pytest.raises(ReplacedProcess):
        entrypoint.main()
    command, options = calls[0]
    assert command == [entrypoint.sys.executable, str(backend_dir / "seed.py")]
    assert options["cwd"] == backend_dir


def test_failed_seed_exits_before_uvicorn(entrypoint, tmp_path, monkeypatch, capsys):
    backend_dir = tmp_path / "backend"
    backend_dir.mkdir()
    monkeypatch.setattr(entrypoint, "BACKEND_DIR", backend_dir)
    monkeypatch.setattr(entrypoint, "DATA_DB", tmp_path / "data" / "3ilens.db")
    monkeypatch.setattr(entrypoint, "SEED_DIR", tmp_path / "missing-seed")
    monkeypatch.setattr(entrypoint.subprocess, "run", lambda *_args, **_kwargs: SimpleNamespace(
        returncode=7, stdout="", stderr="seed could not initialize tables",
    ))
    monkeypatch.setattr(entrypoint.os, "execvp", lambda *_args: pytest.fail("Uvicorn must not start after seed failure"))
    assert entrypoint.main() == 7
    error = capsys.readouterr().err
    assert "Backend seed failed (exit code 7)." in error
    assert "seed could not initialize tables" in error


def test_bank_seed_export_then_import_fills_only_an_empty_bank(entrypoint, tmp_path, capsys):
    path = Path(__file__).resolve().parents[2] / "scripts" / "export_bank_seed.py"
    spec = importlib.util.spec_from_file_location("export_bank_seed", path)
    exporter = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(exporter)

    host_db = tmp_path / "host.db"
    seed_dir = tmp_path / "seed-bank"
    with closing(sqlite3.connect(host_db)) as host:
        host.execute("PRAGMA journal_mode=WAL")
        host.execute("PRAGMA wal_autocheckpoint=0")
        host.execute("CREATE TABLE bank_papers (id INTEGER PRIMARY KEY, slug TEXT UNIQUE)")
        host.execute("CREATE TABLE bank_questions (id INTEGER PRIMARY KEY, paper_id INTEGER, image_path TEXT, legacy TEXT)")
        host.execute("CREATE INDEX ix_bank_questions_paper ON bank_questions (paper_id)")
        host.execute("CREATE TABLE student_submissions (id INTEGER PRIMARY KEY, name TEXT)")
        host.execute("INSERT INTO student_submissions VALUES (1, 'private')")
        host.execute("INSERT INTO bank_papers VALUES (7, 'neet-2018')")
        host.commit()
        host.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        host.execute("INSERT INTO bank_questions VALUES (42, 7, 'question_bank/p1/q001.png', 'x')")  # still in the WAL
        host.commit()
        assert exporter.export(host_db, seed_dir / "bank.db") == {"bank_papers": 1, "bank_questions": 1}
    with closing(sqlite3.connect(seed_dir / "bank.db")) as seed:
        assert {row[0] for row in seed.execute("SELECT name FROM sqlite_master")} >= {
            "bank_papers", "bank_questions", "ix_bank_questions_paper",
        }
        assert "student_submissions" not in {row[0] for row in seed.execute("SELECT name FROM sqlite_master")}
    (seed_dir / "p1").mkdir()
    (seed_dir / "p1" / "q001.png").write_bytes(b"seed")
    (seed_dir / "p1" / "q002.png").write_bytes(b"seed")
    bank_dir = tmp_path / "artifacts" / "question_bank"
    (bank_dir / "p1").mkdir(parents=True)
    (bank_dir / "p1" / "q001.png").write_bytes(b"existing")

    data_db = tmp_path / "data.db"
    with closing(sqlite3.connect(data_db)) as conn:
        conn.execute("CREATE TABLE bank_papers (id INTEGER PRIMARY KEY, slug TEXT, note TEXT DEFAULT 'new')")
        conn.execute("CREATE TABLE bank_questions (id INTEGER PRIMARY KEY, paper_id INTEGER, image_path TEXT)")
        conn.commit()

    assert entrypoint.import_bank_seed(seed_dir, data_db, bank_dir) is True
    assert entrypoint.import_bank_seed(seed_dir, data_db, bank_dir) is False
    with closing(sqlite3.connect(data_db)) as conn:
        assert conn.execute("SELECT * FROM bank_papers").fetchall() == [(7, "neet-2018", "new")]
        assert conn.execute("SELECT * FROM bank_questions").fetchall() == [(42, 7, "question_bank/p1/q001.png")]
    assert (bank_dir / "p1" / "q001.png").read_bytes() == b"existing"
    assert (bank_dir / "p1" / "q002.png").read_bytes() == b"seed"
    assert not (bank_dir / "bank.db").exists()
    assert capsys.readouterr().out == "Imported the question bank (1 questions).\n"
