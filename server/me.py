"""Each person's own database (DATA.md): kept here, synced with their devices, theirs to take.

One SQLite file per person (person_db.py, schema/), under $GTM_PEOPLE (default: a `people`
folder beside the server's own database), named by the person's id.

Who's who, in the server's database:
  persons  (id)                                 a person: our own id (p_…), which their file is named by
  logins   (provider, subject) -> person        the ways to prove you're that person
A login says which person a call is for (X-Login: the site adds it on the web, the phone sends
its own): Google's, an emailed code's (accounts.py), or another service's where an add-on makes
one a way in (access.EXTERNAL). No login has special standing and nothing is keyed by email: an
email can change hands, an account id can't. One person's file is never served to another.

  POST /me/sync       {since, changes: {table: [row, …]}, tables?: [...]}
                      → {rev, more, rows: {table: [row, …]}, accepted, rejected}
       Rows go in when newer (updated_at) than what's here; each accepted row gets the next
       change number (rev). Back come the rows with rev above `since` (only `tables`, if
       given), at most PAGE at a time; `more` says to ask again from the returned rev.
  GET  /me/database   the whole file, a consistent copy, to download
  GET  /me/spreadsheet the same as an Excel workbook, a sheet per table (spreadsheet.py)

Every reply to /me/sync carries the file's id (`db`) and whether it was put back from a
backup (`replace`). A device remembers the id: when it changes, the server's copy is new to it,
so it sends everything it has and pulls from the start; when it changed because of a restore,
it takes the server's sessions and hangboard sets instead of merging (keeping changes it
hadn't sent yet), so a bad change undone by the restore isn't sent straight back
(personal/server.ts).

Rows are the only way in. The server never opens a database file someone sends: adding from a
file reads it on the device (personal/importFile.web.ts) and sends its rows here, through the
same checks as everything else: known tables and columns only, each value the column's type,
text no longer than TEXT_MAX (or LONG_TEXT for notes and settings), and every request at most
MAX_BODY bytes.

Only invited accounts (access.py's allowlist): the phone reaches the server directly with the
data token, which is in the app, so the site's own check isn't enough.

Backups: before the first write of a day, the person's file is copied to
people/backups/<file id>/<YYYY-MM-DD>.db, and the last BACKUP_DAYS days are kept. That covers
our own mistakes (a bad migration, a bad sync); losing the disk is covered by Fly's daily
volume snapshots.

Every call needs the data token (app.py's auth) as well.
"""
import logging
import os
import secrets
import sqlite3
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path

import math
import re

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

import person_db

router = APIRouter(prefix='/me')
log = logging.getLogger('uvicorn.error')

PAGE = 2000
MAX_ROWS = 5000
MAX_BODY = 8 * 1024 * 1024  # a request; a whole history is under 1 MB
TEXT_MAX = 300
LONG_TEXT = {'notes': 10_000, 'remark': 10_000, 'comment': 10_000, 'value': 200_000}
# Declared INTEGER but gym data's values aren't always whole (grade_internal 14.2): any number
# goes in (SQLite keeps a fraction in an INTEGER column as it is).
ANY_NUMBER = {('climbs', 'route_gi'), ('climbs', 'points')}
BACKUP_DAYS = 14
_locks: dict[str, threading.Lock] = {}
_locks_lock = threading.Lock()


def _server_db() -> str:
    import app

    return app.DB


def people_dir() -> Path:
    d = Path(os.environ.get('GTM_PEOPLE') or Path(_server_db()).resolve().parent / 'people')
    d.mkdir(parents=True, exist_ok=True)
    return d


def _person(x_login: str) -> str:
    """The id of the person a call is for, from its login (accounts.who). Invited people only."""
    import accounts

    return accounts.who(x_login)[0]


async def small_body(request: Request):
    """Turn away a request over MAX_BODY before it's read into memory."""
    if request.headers.get('transfer-encoding', '').lower() == 'chunked':
        raise HTTPException(411, 'Content-Length required')
    try:
        n = int(request.headers.get('content-length') or 0)
    except ValueError:
        raise HTTPException(400, 'bad Content-Length')
    if n > MAX_BODY:
        raise HTTPException(413, f'at most {MAX_BODY // (1024 * 1024)} MB a request')


# Google and email sign-ins (accounts.py) open the data of an external login (access.EXTERNAL)
# with the same email, so the people here before them keep their data. Only logins first seen
# before then: an account made later with someone's email can't claim their data that way (it's
# linked from inside the app instead, which proves both).
MATCH_EXTERNAL_BEFORE = 1796428800000  # 2026-12-05 00:00 UTC


def _logins(con: sqlite3.Connection):
    con.execute('CREATE TABLE IF NOT EXISTS persons (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)')
    con.execute(
        'CREATE TABLE IF NOT EXISTS logins (provider TEXT NOT NULL, subject TEXT NOT NULL, person TEXT NOT NULL REFERENCES persons (id),'
        ' created_at INTEGER NOT NULL, PRIMARY KEY (provider, subject))'
    )
    if 'email' not in [r[1] for r in con.execute('PRAGMA table_info(logins)')]:
        con.execute('ALTER TABLE logins ADD COLUMN email TEXT')  # as the login last said, lower case


def _external_provider() -> str | None:
    import access

    return access.EXTERNAL[0] if access.EXTERNAL else None


def person_of(provider: str, subject: str, email: str | None = None) -> str:
    """The person a login belongs to; a new person the first time a login is seen.

    Databases made before logins existed were filed by email (table `people`, Dec 2026): the
    first time such a person's login is seen, it's linked to their file by email, once, and the
    email row goes, so an email passed on later can't claim it. A Google or email login (both
    prove the address) joins the person of an early external login with that email
    (MATCH_EXTERNAL_BEFORE).
    """
    now = int(time.time() * 1000)
    email = email.strip().lower() if email else None
    con = sqlite3.connect(_server_db(), timeout=10, isolation_level=None)
    try:
        _logins(con)
        con.execute('BEGIN IMMEDIATE')
        try:
            row = con.execute('SELECT person, email FROM logins WHERE provider = ? AND subject = ?', (provider, subject)).fetchone()
            if row:
                if email and row[1] != email:
                    con.execute('UPDATE logins SET email = ? WHERE provider = ? AND subject = ?', (email, provider, subject))
                con.execute('COMMIT')
                return row[0]
            pid = None
            old = con.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'people'").fetchone()
            if old and email:
                hit = con.execute('SELECT file FROM people WHERE email = ?', (email,)).fetchone()
                if hit:
                    pid = hit[0]
                    con.execute('DELETE FROM people WHERE email = ?', (email,))
                    log.info('me: linked a %s login to its database, filed by email until now', provider)
            external = _external_provider()
            if not pid and email and external and provider in ('google', 'email'):
                hit = con.execute(
                    'SELECT person FROM logins WHERE provider = ? AND email = ? AND created_at < ? ORDER BY created_at LIMIT 1',
                    (external, email, MATCH_EXTERNAL_BEFORE),
                ).fetchone()
                if hit:
                    pid = hit[0]
                    log.info('me: a %s login joined the person of an external login with the same email', provider)
            pid = pid or 'p_' + secrets.token_hex(12)
            con.execute('INSERT OR IGNORE INTO persons (id, created_at) VALUES (?, ?)', (pid, now))
            con.execute(
                'INSERT INTO logins (provider, subject, person, created_at, email) VALUES (?, ?, ?, ?, ?)', (provider, subject, pid, now, email)
            )
            con.execute('COMMIT')
            return pid
        except BaseException:
            con.execute('ROLLBACK')
            raise
    finally:
        con.close()


def emails_of(pid: str) -> list[str]:
    """Every email the person's logins have given (to check the invite list with)."""
    con = sqlite3.connect(_server_db(), timeout=10)
    try:
        _logins(con)
        return [r[0] for r in con.execute('SELECT DISTINCT email FROM logins WHERE person = ? AND email IS NOT NULL', (pid,))]
    finally:
        con.close()


def login_person(provider: str, subject: str) -> str | None:
    """The person a login already belongs to, without making one."""
    con = sqlite3.connect(_server_db(), timeout=10)
    try:
        _logins(con)
        row = con.execute('SELECT person FROM logins WHERE provider = ? AND subject = ?', (provider, subject)).fetchone()
        return row[0] if row else None
    finally:
        con.close()


def person_of_join(provider: str, subject: str, email: str | None, pid: str):
    """Add a login to an existing person (linking an account from inside the app)."""
    now = int(time.time() * 1000)
    con = sqlite3.connect(_server_db(), timeout=10)
    try:
        _logins(con)
        con.execute(
            'INSERT OR IGNORE INTO logins (provider, subject, person, created_at, email) VALUES (?, ?, ?, ?, ?)',
            (provider, subject, pid, now, (email or '').strip().lower() or None),
        )
        con.commit()
    finally:
        con.close()


def move_logins(src: str, dst: str):
    """Every login of person `src` now opens `dst` (src had no data of its own)."""
    con = sqlite3.connect(_server_db(), timeout=10)
    try:
        _logins(con)
        con.execute('UPDATE logins SET person = ? WHERE person = ?', (dst, src))
        con.commit()
    finally:
        con.close()


def has_data(pid: str) -> bool:
    """Whether the person's file holds any record (deleted ones count: they were data). Settings
    don't: every device sends its own on its first sync, so a person who has only signed in
    has some, and they'd stop a new person moving onto a linked account's data."""
    path = people_dir() / f'{pid}.db'
    if not path.exists():
        return False
    with person(pid) as con:
        return any(con.execute(f'SELECT 1 FROM {t} LIMIT 1').fetchone() for t in record_tables(con) if t != 'settings')


def backup(con: sqlite3.Connection, fid: str):
    """Today's copy of the person's file, if there isn't one yet; keeps BACKUP_DAYS days."""
    d = people_dir() / 'backups' / fid
    today = d / f'{time.strftime("%Y-%m-%d", time.gmtime())}.db'
    if today.exists():
        return
    d.mkdir(parents=True, exist_ok=True)
    try:
        con.execute('VACUUM INTO ?', (str(today),))
    except sqlite3.Error as e:
        log.warning('backup of %s failed: %s', fid, e)
        return
    for old in sorted(d.glob('[0-9]*.db'))[:-BACKUP_DAYS]:  # daily ones only: a file kept by a restore stays
        old.unlink(missing_ok=True)


@contextmanager
def person(fid: str, writing: bool = False):
    """The person's database, one caller at a time. Backed up before the day's first write."""
    with _locks_lock:
        lock = _locks.setdefault(fid, threading.Lock())
    with lock:
        path = people_dir() / f'{fid}.db'
        existed = path.exists()
        con = person_db.open_person(path)
        try:
            if writing and existed:
                backup(con, fid)
            yield con
        finally:
            con.close()


_cols_cache: dict[str, list[str]] = {}


_types_cache: dict[str, dict[str, str]] = {}
_blank_cache: dict[str, dict[str, object]] = {}  # table -> what a deleted row's columns become


def record_tables(con: sqlite3.Connection) -> dict[str, list[str]]:
    """Every table that holds records, with its columns (meta isn't one)."""
    if not _cols_cache:
        for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'meta' ORDER BY name"):
            info = list(con.execute(f'PRAGMA table_info({t})'))
            _cols_cache[t] = [r[1] for r in info]
            _types_cache[t] = {r[1]: r[2].upper() for r in info}
            _blank_cache[t] = {
                r[1]: (('' if r[2].upper() == 'TEXT' else 0) if r[3] else None)
                for r in info
                if r[1] not in ('id', 'updated_at', 'deleted', 'rev')
            }
    return _cols_cache


def _check_value(table: str, col: str, v):
    """A value must be the column's type, and text not too long."""
    if v is None:
        return
    kind = _types_cache[table][col]
    if (table, col) in ANY_NUMBER:
        kind = 'REAL'
    if kind == 'TEXT':
        if not isinstance(v, str):
            raise ValueError(f'{col}: expected text')
        if len(v) > LONG_TEXT.get(col, TEXT_MAX):
            raise ValueError(f'{col}: too long')
    elif kind == 'INTEGER':
        if isinstance(v, bool) or not isinstance(v, int) or not -(2**63) <= v < 2**63:
            raise ValueError(f'{col}: expected a whole number')
    elif kind == 'REAL':
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise ValueError(f'{col}: expected a number')
    else:
        raise ValueError(f'{col}: unknown type {kind}')


class Sync(BaseModel):
    since: int = 0
    changes: dict[str, list[dict]] = {}
    tables: list[str] | None = None
    app: str = Field(default='', max_length=64)


def _apply(con: sqlite3.Connection, table: str, cols: list[str], row: dict, rev: int) -> bool:
    """Put one row in if it's newer than what's here. True if it changed anything."""
    rid, at = row.get('id'), row.get('updated_at')
    if not isinstance(rid, str) or not rid or not isinstance(at, int):
        raise ValueError('needs id and updated_at')
    unknown = set(row) - set(cols)
    if unknown:
        raise ValueError(f'unknown columns: {", ".join(sorted(unknown)[:5])}'[:200])
    for k, v in row.items():
        if k != 'rev':
            _check_value(table, k, v)
    if row.get('deleted') not in (None, 0, 1):
        raise ValueError('deleted: expected 0 or 1')
    cur = con.execute(f'SELECT updated_at FROM {table} WHERE id = ?', (rid,)).fetchone()
    if cur and cur[0] >= at:
        return False
    if row.get('deleted'):
        if not cur:
            return False  # nothing here to delete
        # a deleted entry keeps nothing but its id and when: its content is cleared
        blank = _blank_cache[table]
        sets = ', '.join(f'{c} = ?' for c in blank)
        con.execute(f'UPDATE {table} SET deleted = 1, updated_at = ?, rev = ?, {sets} WHERE id = ?', (at, rev, *blank.values(), rid))
        return True
    if table == 'climbs' and row.get('gt_id') is not None:
        # the same climb in a linked gym app under another id: logged on one device (its own
        # id), read in from the gym app on another. The first one here stands.
        twin = con.execute('SELECT 1 FROM climbs WHERE gt_id = ? AND id != ? AND deleted = 0', (row['gt_id'], rid)).fetchone()
        if twin:
            return False
    vals = {k: v for k, v in row.items() if k != 'rev'}
    vals['deleted'] = 0
    vals['rev'] = rev
    names = list(vals)
    con.execute(
        f'INSERT OR REPLACE INTO {table} ({", ".join(names)}) VALUES ({", ".join("?" for _ in names)})',
        [vals[n] for n in names],
    )
    return True


def _write(con: sqlite3.Connection, tables: dict[str, list[str]], changes) -> tuple[int, list[dict], int]:
    """Put rows in, newest wins, each accepted row getting the next change number."""
    rev = int((con.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone() or ['0'])[0])
    accepted, rejected = 0, []
    with con:
        for table, rows in changes:
            for row in rows:
                con.execute('SAVEPOINT row')
                try:
                    if _apply(con, table, tables[table], row, rev + 1):
                        rev += 1
                        accepted += 1
                        if table == 'hang_sets' and 'training_sets' in tables:
                            # schema 3 copied it to training_sets (a trigger): its own change number
                            rev += 1
                            con.execute('UPDATE training_sets SET rev = ? WHERE id = ?', (rev, row['id']))
                    con.execute('RELEASE row')
                except (ValueError, sqlite3.Error) as e:
                    con.execute('ROLLBACK TO row')
                    con.execute('RELEASE row')
                    rid = row.get('id')
                    rejected.append({'table': table, 'id': rid[:200] if isinstance(rid, str) else None, 'error': str(e)[:200]})
        con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('rev', ?)", (str(rev),))
    if rejected:
        log.warning('me rejected %d rows: %s', len(rejected), rejected[:5])
    return accepted, rejected, rev


@router.post('/sync', dependencies=[Depends(small_body)])
def sync(body: Sync, x_login: str = Header(default='')):
    pid = _person(x_login)
    if sum(len(v) for v in body.changes.values()) > MAX_ROWS:
        raise HTTPException(413, f'at most {MAX_ROWS} rows a call')
    with person(pid, writing=bool(body.changes)) as con:
        tables = record_tables(con)
        bad = [t for t in [*body.changes, *(body.tables or [])] if t not in tables]
        if bad:
            raise HTTPException(400, f'unknown tables: {", ".join(sorted(set(bad)))}')
        accepted, rejected, rev = _write(con, tables, body.changes.items())

        # what changed since the device last looked, oldest first, a page at a time
        want = body.tables if body.tables is not None else list(tables)
        found: list[tuple[int, str, dict]] = []
        for t in want:
            cols = tables[t]
            for r in con.execute(f'SELECT {", ".join(cols)} FROM {t} WHERE rev > ? ORDER BY rev LIMIT ?', (body.since, PAGE + 1)):
                d = dict(zip(cols, r))
                found.append((d['rev'], t, d))
        found.sort(key=lambda x: x[0])
        more = len(found) > PAGE
        found = found[:PAGE]
        out: dict[str, list[dict]] = {}
        for _, t, d in found:
            out.setdefault(t, []).append(d)
        upto = found[-1][0] if more else rev
        return {
            'rev': upto,
            'more': more,
            'rows': out,
            'accepted': accepted,
            'rejected': rejected,
            'db': person_db.meta(con, 'db_id'),
            'replace': person_db.meta(con, 'restored_from') is not None,
        }


@router.get('/database')
def database(x_login: str = Header(default='')):
    """The person's whole file: a consistent copy (VACUUM INTO), never the live file mid-write."""
    pid = _person(x_login)
    fd, tmp = tempfile.mkstemp(suffix='.db', dir=people_dir())
    os.close(fd)
    os.remove(tmp)  # VACUUM INTO wants a path that doesn't exist yet
    with person(pid) as con:
        con.execute('VACUUM INTO ?', (tmp,))
    name = f'sessionlog-{time.strftime("%Y-%m-%d")}.db'
    return FileResponse(tmp, media_type='application/vnd.sqlite3', filename=name, background=BackgroundTask(os.remove, tmp))


@router.get('/spreadsheet')
def spreadsheet(x_login: str = Header(default='')):
    """The same data as an Excel workbook, a sheet per table (spreadsheet.py)."""
    import spreadsheet as xlsx

    pid = _person(x_login)
    fd, tmp = tempfile.mkstemp(suffix='.xlsx', dir=people_dir())
    os.close(fd)
    with person(pid) as con:
        xlsx.write(con, tmp)
    name = f'sessionlog-{time.strftime("%Y-%m-%d")}.xlsx'
    return FileResponse(
        tmp, media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename=name, background=BackgroundTask(os.remove, tmp)
    )



# ── putting a backup back (run on the server: fly ssh console -C "python me.py …") ──


def _people_rows():
    con = sqlite3.connect(_server_db())
    try:
        if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'logins'").fetchone():
            return []
        return con.execute('SELECT person, provider, subject FROM logins ORDER BY person').fetchall()
    finally:
        con.close()


def restore(pid: str, source: str) -> Path:
    """Put a backup in place of a person's database. Returns where the current file was saved.

    The current file is kept first (backups/<person>/before-restore-<time>.db), so a restore can
    itself be undone. The swap is atomic, but a sync landing at that very moment (from another
    process: the server) could be lost: run it when the person isn't syncing. The restored file gets a new id and is marked restored, which tells devices
    to take its sessions and hangboard sets rather than merge theirs into it.
    """
    if not re.fullmatch(r'p_[0-9a-f]{24}', pid):
        raise SystemExit(f'not a person id: {pid}')
    d = people_dir() / 'backups' / pid
    src = Path(source) if '/' in source else d / (source if source.endswith('.db') else f'{source}.db')
    if not src.exists():
        raise SystemExit(f'no backup {src}; have: {", ".join(p.name for p in sorted(d.glob("*.db"))) or "none"}')
    live = people_dir() / f'{pid}.db'
    with _locks_lock:
        lock = _locks.setdefault(pid, threading.Lock())
    with lock:
        # a copy of the backup, brought up to date and marked, then swapped in whole
        fd, tmp = tempfile.mkstemp(suffix='.db', dir=people_dir())
        os.close(fd)
        os.remove(tmp)
        s = sqlite3.connect(src)
        s.execute('VACUUM INTO ?', (tmp,))
        s.close()
        con = person_db.open_person(tmp)
        with con:
            con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('db_id', ?)", (person_db.new_db_id(),))
            con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('restored_from', ?)", (src.name,))
            con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('restored_at', ?)", (str(int(time.time() * 1000)),))
        con.execute('PRAGMA journal_mode = DELETE')
        con.close()
        d.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime('%Y-%m-%dT%H%M%S', time.gmtime())
        kept = d / f'before-restore-{stamp}.db'
        n = 1
        while kept.exists():
            n += 1
            kept = d / f'before-restore-{stamp}-{n}.db'
        if live.exists():
            cur = sqlite3.connect(live)
            cur.execute('VACUUM INTO ?', (str(kept),))
            cur.close()
        for side in ('-wal', '-shm'):
            Path(str(live) + side).unlink(missing_ok=True)
        os.replace(tmp, live)
    log.warning('me: %s restored from %s (the file before is %s)', pid, src.name, kept.name)
    return kept


def main(argv: list[str]) -> int:
    """  python me.py people                      who's who: person, login
  python me.py backups PERSON               a person's backups
  python me.py restore PERSON BACKUP        put a backup back (a date, a file name, or a path)"""
    cmd, *rest = argv or ['people']
    if cmd == 'people':
        for pid, provider, subject in _people_rows():
            f = people_dir() / f'{pid}.db'
            print(pid, provider, subject, f'{f.stat().st_size // 1024} KB' if f.exists() else 'no file')
    elif cmd == 'backups' and len(rest) == 1:
        for p in sorted((people_dir() / 'backups' / rest[0]).glob('*.db')):
            print(p.name, f'{p.stat().st_size // 1024} KB')
    elif cmd == 'restore' and len(rest) == 2:
        kept = restore(rest[0], rest[1])
        print(f'restored; the file as it was is kept as {kept.name}')
    else:
        print(main.__doc__)
        return 2
    return 0


if __name__ == '__main__':
    import sys

    logging.basicConfig(level=logging.INFO)
    sys.exit(main(sys.argv[1:]))
