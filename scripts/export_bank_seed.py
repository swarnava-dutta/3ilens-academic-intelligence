"""Write the past-paper question bank (bank_papers, bank_questions) to artifacts/question_bank/bank.db.

The backend image bakes artifacts/question_bank/ in (bank.db plus the question PNGs), and the
container entrypoint fills an empty bank from it. The source database is only read, pending WAL
pages included. Re-run after ingesting papers; start.bat then rebuilds the backend image.

Usage: python scripts/export_bank_seed.py [SOURCE_DB] [OUTPUT_DB]
"""
from __future__ import annotations

import os
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SOURCE_DB = REPO_ROOT / "backend" / "3ilens.db"
OUTPUT_DB = REPO_ROOT / "artifacts" / "question_bank" / "bank.db"
TABLES = ("bank_papers", "bank_questions")


def export(source: Path, output: Path) -> dict[str, int]:
    """Copy the bank tables with their schema and indexes into a new file; returns row counts."""
    source, output = Path(source), Path(output)
    if not source.is_file():
        raise FileNotFoundError(f"No database at {source}")
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + ".tmp")
    partial.unlink(missing_ok=True)
    with closing(sqlite3.connect(partial, uri=True)) as out:  # uri=True lets ATTACH open the source read-only
        out.execute("ATTACH DATABASE ? AS src", (source.resolve().as_uri() + "?mode=ro",))
        schema = out.execute(
            "SELECT type, sql FROM src.sqlite_master WHERE tbl_name IN (?, ?) AND sql IS NOT NULL",
            TABLES,
        ).fetchall()
        for kind, sql in schema:
            if kind == "table":
                out.execute(sql)
        with out:  # one transaction, so both tables come from the same snapshot
            for table in TABLES:
                out.execute(f"INSERT INTO main.{table} SELECT * FROM src.{table}")
        for kind, sql in schema:
            if kind == "index":
                out.execute(sql)
        counts = {table: out.execute(f"SELECT COUNT(*) FROM main.{table}").fetchone()[0] for table in TABLES}
    os.replace(partial, output)
    return counts


def main(argv: list[str]) -> int:
    source = Path(argv[0]) if argv else SOURCE_DB
    output = Path(argv[1]) if len(argv) > 1 else OUTPUT_DB
    try:
        counts = export(source, output)
    except (OSError, sqlite3.Error) as exc:
        print(f"Question bank export failed: {exc}", file=sys.stderr)
        return 1
    rows = ", ".join(f"{table} {count}" for table, count in counts.items())
    print(f"Wrote {output} ({output.stat().st_size / 1e6:.1f} MB): {rows}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
