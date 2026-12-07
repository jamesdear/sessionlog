"""One person's database: a SQLite file that is theirs (DATA.md).

The schema is the numbered SQL files in schema/ (001_initial.sql, 002_….sql …), applied in
order; PRAGMA user_version is the last one applied. Opening a file brings it up to date, so
a file downloaded long ago opens in any newer SessionLog. A file from newer code than this
is refused rather than guessed at.

Each migration runs in one transaction with its user_version bump: a crash part-way leaves
the file as it was, and the next open runs it again.

  open_person(path) -> sqlite3.Connection   (made if missing, migrated up)

Every file has an id (meta 'db_id'), made with it and changed only when the file is put back
from a backup (me.py restore): devices that see a new id know the server's copy was replaced.
"""
import re
import secrets
import sqlite3
import time
from pathlib import Path

SCHEMA_DIR = Path(__file__).parent / 'schema'
_NAME = re.compile(r'^(\d{3})_[a-z0-9_]+\.sql$')


class TooNew(Exception):
    """The file was written by newer code than this: its schema is unknown here."""


def migrations() -> list[tuple[int, str, str]]:
    """(number, file name, sql) for every migration, in order; numbers run 1, 2, 3… without gaps."""
    out = []
    for f in sorted(SCHEMA_DIR.iterdir()):
        m = _NAME.match(f.name)
        if m:
            out.append((int(m.group(1)), f.name, f.read_text()))
    for i, (n, name, _) in enumerate(out, start=1):
        if n != i:
            raise RuntimeError(f'schema/{name}: expected migration {i:03d}')
    return out


def latest() -> int:
    return len(migrations())


def version(con: sqlite3.Connection) -> int:
    return con.execute('PRAGMA user_version').fetchone()[0]


def migrate(con: sqlite3.Connection, app_version: str = 'server') -> int:
    """Apply every migration newer than the file's version; returns the version it ends at."""
    have = version(con)
    steps = migrations()
    if have > len(steps):
        raise TooNew(f'schema {have}, this code knows up to {len(steps)}')
    for n, name, sql in steps[have:]:
        # executescript commits first, so the transaction is spelled out in the script itself
        try:
            con.executescript(f'BEGIN;\n{sql}\nPRAGMA user_version = {n};\nCOMMIT;')
        except Exception:
            if con.in_transaction:
                con.execute('ROLLBACK')
            raise
    if version(con) != have:
        now = str(int(time.time() * 1000))
        with con:
            con.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('created_at', ?)", (now,))
            con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', ?)", (str(version(con)),))
            con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('migrated_by', ?)", (app_version,))
    return version(con)


def open_person(path: str | Path, app_version: str = 'server') -> sqlite3.Connection:
    con = sqlite3.connect(str(path), timeout=10)
    con.execute('PRAGMA journal_mode = WAL')
    con.execute('PRAGMA foreign_keys = ON')
    # what's deleted or cleared is overwritten on disk, not left in free pages
    con.execute('PRAGMA secure_delete = ON')
    try:
        migrate(con, app_version)
        if not con.execute("SELECT 1 FROM meta WHERE key = 'db_id'").fetchone():
            with con:
                con.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('db_id', ?)", (new_db_id(),))
    except Exception:
        con.close()
        raise
    return con


def new_db_id() -> str:
    return 'db_' + secrets.token_hex(8)


def meta(con: sqlite3.Connection, key: str) -> str | None:
    row = con.execute('SELECT value FROM meta WHERE key = ?', (key,)).fetchone()
    return row[0] if row else None
