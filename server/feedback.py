"""Bugs and ideas from the people trying the app: the button on every screen (ours/feedback),
and crashes the app reports by itself (ours/feedback/crash.ts: kind 'crash').

A report is what they typed, whether it's a bug or an idea, where they were (the screen's name
and its params), what they're running (platform, window size, app version) and, when the device
could take one, a picture of the screen as it was before the button was pressed. Who sent it
comes from their login, as for /me (accounts.who): invited people only.

  POST /feedback               {kind, text, screen, params?, device?, shot?}  -> {id}
       kind: bug | idea | crash. A person's crashes are kept to CRASHES an hour (429 past that).
       shot: a JPEG or PNG as a data: URL, at most MAX_SHOT bytes once decoded.
  GET  /feedback               the newest reports, for admins only (usage.py's $ADMINS)
  GET  /feedback/{id}/shot     a report's picture, admins only
  POST /feedback/{id}/done     {done: bool}  ticked off, admins only

On the server:  fly ssh console -a <data app> -C "python feedback.py"  prints the list.
"""
import base64
import binascii
import json
import os
import re
import sqlite3
import sys
import time
from contextlib import contextmanager

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError

MAX_SHOT = 3 * 1024 * 1024
MAX_BODY = 6 * 1024 * 1024  # a shot, base64'd, and the rest
LIST = 200
CRASHES = 30  # an hour, a person: a crash loop mustn't fill the table

router = APIRouter()


def _db_path() -> str:
    import app  # the DB path lives in app.py (tests point it at a temp file)

    return app.DB


@contextmanager
def db(path: str | None = None):
    con = sqlite3.connect(path or _db_path(), timeout=10)
    try:
        con.execute(
            'CREATE TABLE IF NOT EXISTS feedback ('
            ' id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, person TEXT NOT NULL, email TEXT NOT NULL,'
            ' kind TEXT NOT NULL, text TEXT NOT NULL, screen TEXT NOT NULL, params TEXT, device TEXT,'
            ' shot BLOB, shot_type TEXT, done INTEGER NOT NULL DEFAULT 0)'
        )
        yield con
        con.commit()
    finally:
        con.close()


class Report(BaseModel):
    kind: str = Field(pattern=r'^(bug|idea|crash)$')
    text: str = Field(min_length=1, max_length=5000)
    screen: str = Field(max_length=200)
    params: dict | None = None
    device: dict | None = None
    shot: str | None = None


def _small(d: dict | None, limit: int = 4000) -> str | None:
    if not d:
        return None
    s = json.dumps(d, default=str)
    return s if len(s) <= limit else json.dumps({'truncated': s[:limit]})


def _shot(url: str | None) -> tuple[bytes | None, str | None]:
    if not url:
        return None, None
    m = re.fullmatch(r'data:(image/(?:jpeg|png));base64,([A-Za-z0-9+/=\s]+)', url)
    if not m:
        raise HTTPException(400, 'shot: a JPEG or PNG data URL')
    try:
        raw = base64.b64decode(m.group(2), validate=False)
    except binascii.Error:
        raise HTTPException(400, 'shot: bad base64')
    if len(raw) > MAX_SHOT:
        raise HTTPException(413, 'shot too big')
    return raw, m.group(1)


def _admin(login: str):
    import accounts
    import me
    import usage

    pid, email = accounts.who(login)
    if not ({email.lower(), *me.emails_of(pid)} & usage.admins()):
        raise HTTPException(403, 'admins only')


@router.post('/feedback')
async def send(request: Request, x_login: str = Header(default='')):
    import accounts

    n = int(request.headers.get('content-length') or 0)
    if n > MAX_BODY:
        raise HTTPException(413, 'report too big')
    pid, email = accounts.who(x_login)
    try:
        body = Report.model_validate(await request.json())
    except (ValidationError, ValueError) as e:
        raise HTTPException(422, str(e)[:500])
    shot, shot_type = _shot(body.shot)
    with db() as con:
        if body.kind == 'crash':
            (n,) = con.execute("SELECT COUNT(*) FROM feedback WHERE person = ? AND kind = 'crash' AND at > ?", (pid, time.time() - 3600)).fetchone()
            if n >= CRASHES:
                raise HTTPException(429, 'too many crash reports')
        cur = con.execute(
            'INSERT INTO feedback (at, person, email, kind, text, screen, params, device, shot, shot_type) VALUES (?,?,?,?,?,?,?,?,?,?)',
            (time.time(), pid, email.lower(), body.kind, body.text.strip(), body.screen, _small(body.params), _small(body.device), shot, shot_type),
        )
        return {'id': cur.lastrowid}


def listing(con: sqlite3.Connection) -> list[dict]:
    return [
        {
            'id': i,
            'at': at,
            'email': email,
            'kind': kind,
            'text': text,
            'screen': screen,
            'params': json.loads(params) if params else None,
            'device': json.loads(device) if device else None,
            'shot': bool(has_shot),
            'done': bool(done),
        }
        for i, at, email, kind, text, screen, params, device, has_shot, done in con.execute(
            'SELECT id, at, email, kind, text, screen, params, device, shot IS NOT NULL, done FROM feedback ORDER BY id DESC LIMIT ?', (LIST,)
        )
    ]


@router.get('/feedback')
def reports(x_login: str = Header(default='')):
    _admin(x_login)
    with db() as con:
        return {'reports': listing(con)}


@router.get('/feedback/{rid}/shot')
def shot(rid: int, x_login: str = Header(default='')):
    _admin(x_login)
    with db() as con:
        row = con.execute('SELECT shot, shot_type FROM feedback WHERE id = ?', (rid,)).fetchone()
    if not row or not row[0]:
        raise HTTPException(404, 'no picture')
    return Response(row[0], media_type=row[1], headers={'Cache-Control': 'private, max-age=86400'})


class Done(BaseModel):
    done: bool


@router.post('/feedback/{rid}/done')
def done(rid: int, body: Done, x_login: str = Header(default='')):
    _admin(x_login)
    with db() as con:
        con.execute('UPDATE feedback SET done = ? WHERE id = ?', (int(body.done), rid))
    return {'ok': True}


def main() -> int:
    from datetime import datetime

    with db(os.environ.get('GTM_DB', 'routes.db')) as con:
        rows = listing(con)
    for r in reversed(rows):
        when = datetime.fromtimestamp(r['at']).strftime('%d %b %H:%M')
        flag = 'done' if r['done'] else r['kind']
        print(f"#{r['id']:<4} {when}  {flag:<4}  {r['email']:<30} {r['screen']}{'  [shot]' if r['shot'] else ''}")
        print(f"      {r['text']}\n")
    return 0


if __name__ == '__main__':
    sys.exit(main())
