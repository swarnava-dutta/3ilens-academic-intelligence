"""Import the optional host database once, seed it, and start one API process."""
from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

BACKEND_DIR = Path("/app/backend")
SEED_DIR = Path("/seed")
DATA_DB = Path("/data/3ilens.db")
LLM_ENV_PREFIXES = ("ANTHROPIC_", "OPENAI_", "OPEN_API_")
JSON_STRING = re.compile(r'"(?:[^"\\]|\\.)*"')
JSON_ESCAPE = re.compile(r'\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])')


def _quote_identifier(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _json_prefix_end(token: str, character_count: int) -> int:
    """Locate a decoded prefix without reserializing the remaining JSON string."""
    index = 1
    for _ in range(character_count):
        if token[index] != "\\":
            index += 1
        elif token[index + 1] != "u":
            index += 2
        else:
            codepoint = int(token[index + 2:index + 6], 16)
            index += 6
            if (
                0xD800 <= codepoint <= 0xDBFF
                and token[index:index + 2] == r"\u"
                and 0xDC00 <= int(token[index + 2:index + 6], 16) <= 0xDFFF
            ):
                index += 6
    return index


def _rewrite_text(value: str, root: re.Pattern[str]) -> str:
    match = root.match(value)
    if match is not None:
        return "/app" + value[match.end():].replace("\\", "/")

    def rewrite_string(token_match: re.Match[str]) -> str:
        token = token_match.group()
        try:
            decoded = json.loads(token)
        except ValueError:
            return token
        prefix = root.match(decoded)
        if prefix is None:
            return token
        suffix = token[_json_prefix_end(token, prefix.end()):-1]

        def rewrite_separator(escape: re.Match[str]) -> str:
            return "/" if json.loads('"' + escape.group() + '"') in ("\\", "/") else escape.group()

        return '"/app' + JSON_ESCAPE.sub(rewrite_separator, suffix) + '"'

    return JSON_STRING.sub(rewrite_string, value)


def rewrite_host_paths(conn: sqlite3.Connection, host_root: str | None) -> int:
    """Rewrite text-valued columns in one transaction, preserving unrelated bytes."""
    if not host_root:
        return 0
    normalized_root = host_root.rstrip("\\/").replace("\\", "/")
    if not normalized_root:
        return 0
    pattern = re.escape(normalized_root).replace("/", r"[\\/]")
    root = re.compile(pattern + r"(?=$|[\\/])", re.IGNORECASE)
    function = "docker_rewrite_host_path"
    conn.create_function(function, 1, lambda value: _rewrite_text(value, root), deterministic=True)
    changed = 0
    try:
        with conn:
            tables = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
            for (name,) in tables:
                table = _quote_identifier(name)
                columns = conn.execute(f"PRAGMA table_info({table})").fetchall()
                for column in columns:
                    field = _quote_identifier(column[1])
                    result = conn.execute(
                        f"UPDATE {table} SET {field} = {function}({field}) "
                        f"WHERE typeof({field}) = 'text' AND {function}({field}) <> {field}"
                    )
                    changed += result.rowcount
    finally:
        conn.create_function(function, 1, None)
    return changed


def import_host_db(seed_dir: Path, data_db: Path, host_root: str | None = None) -> bool:
    """Import a writable snapshot of the read-only seed, including pending WAL pages."""
    seed_dir, data_db = Path(seed_dir), Path(data_db)
    data_db.parent.mkdir(parents=True, exist_ok=True)
    if data_db.exists():
        print("Using existing container database.", flush=True)
        return False
    seed_db = seed_dir / "3ilens.db"
    if not seed_db.is_file():
        with closing(sqlite3.connect(data_db)):
            pass
        print("Starting with a fresh database.", flush=True)
        return False

    try:
        with tempfile.TemporaryDirectory(prefix="3ilens-seed-", dir=data_db.parent) as temporary:
            snapshot = Path(temporary) / "3ilens.db"
            shutil.copyfile(seed_db, snapshot)
            for suffix in ("-wal", "-shm"):
                try:
                    shutil.copyfile(Path(str(seed_db) + suffix), Path(str(snapshot) + suffix))
                except FileNotFoundError:
                    pass
            with closing(sqlite3.connect(snapshot)) as source:
                checkpoint = source.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
                if checkpoint[0] != 0:
                    raise sqlite3.OperationalError("Could not checkpoint the copied host database.")
                with closing(sqlite3.connect(data_db)) as destination:
                    source.backup(destination)
                    if host_root:
                        rewrite_host_paths(destination, host_root)
                    else:
                        print("Warning: HOST_REPO_ROOT is unset; imported paths were not rewritten.", flush=True)
    except BaseException:
        for suffix in ("", "-wal", "-shm", "-journal"):
            Path(str(data_db) + suffix).unlink(missing_ok=True)
        raise
    print("Imported host database.", flush=True)
    return True


def preserve_project_env(repo_root: Path) -> None:
    """Let config.py retain Compose LLM variables without storing their values."""
    names = sorted(
        name for name in os.environ
        if name.upper().startswith(LLM_ENV_PREFIXES)
        and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name)
    )
    # config.py requires these names in /app/.env. dotenv resolves each reference
    # from the inherited environment, so this file contains no credential values.
    env_file = Path(repo_root) / ".env"
    descriptor = os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
        handle.writelines(f"{name}=${{{name}}}\n" for name in names)
    env_file.chmod(0o600)


def main() -> int:
    try:
        import_host_db(SEED_DIR, DATA_DB, os.environ.get("HOST_REPO_ROOT"))
        preserve_project_env(BACKEND_DIR.parent)
        seed = subprocess.run(
            [sys.executable, str(BACKEND_DIR / "seed.py")],
            cwd=BACKEND_DIR,
            capture_output=True,
            text=True,
        )
        if seed.returncode:
            print(f"Backend seed failed (exit code {seed.returncode}).", file=sys.stderr, flush=True)
            error = seed.stderr.strip() or seed.stdout.strip()
            if error:
                print(error, file=sys.stderr, flush=True)
            return seed.returncode if seed.returncode > 0 else 1
        demo_seed = BACKEND_DIR.parent / "scripts" / "seed_demo_institute.py"
        if os.environ.get("SEED_DEMO_INSTITUTE") == "1" and demo_seed.exists():
            # Optional synthetic demo (branches, faculty, demo students); idempotent, adds rows only.
            demo = subprocess.run([sys.executable, str(demo_seed)], cwd=BACKEND_DIR, capture_output=True, text=True)
            print("Demo institute seeded." if demo.returncode == 0 else f"Demo seed failed: {demo.stderr.strip()[-300:]}", flush=True)
        os.chdir(BACKEND_DIR)
        os.environ["WEB_CONCURRENCY"] = "1"
        os.environ["UVICORN_WORKERS"] = "1"
        os.execvp("uvicorn", [
            "uvicorn", "main:app", "--host", "0.0.0.0", "--port", os.environ.get("PORT", "8000"),
        ])
    except (OSError, sqlite3.Error) as exc:
        print(f"Backend startup failed: {exc}", file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
