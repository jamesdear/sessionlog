"""API keys: programmatic access to SessionLog, as yourself.

A key ("slk_…") stands in for a sign-in wherever the app sends one, on the site's /data/*
(web/Caddyfile → /access here → the data server): your database (GET /me/database), and for
admins Reports (GET /feedback) and Site activity (GET /usage).

  curl -H "Authorization: Bearer slk_…" https://sessionlog.io/data/feedback

Each key has a scope:
  read   GET requests only
  full   anything a signed-in device can do (syncing rows in, ticking reports done)
Keys reach the data server only (not the site's relays to other services), can't
make or see other keys, and work until they're revoked. Only a hash is kept; the key itself is
shown once, when it's made. Who's invited is checked on every call, as for any sign-in.

Managed with a sign-in (not a key), from Account → API keys:
  GET    /session/keys          your keys: id, name, scope, start of the key, made, last used
  POST   /session/keys          {name, scope}  -> {key, …}  (the only time the key is shown)
  DELETE /session/keys/{id}     revoke
"""
import hashlib
import secrets
import sqlite3
import time
from contextlib import contextmanager

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

PREFIX = 'slk_'
MAX_KEYS = 20
TOUCH_S = 60  # last-used is written at most this often

router = APIRouter(prefix='/session/keys')


def _db_path() -> str:
    import app

    return app.DB


@contextmanager
def db():
    con = sqlite3.connect(_db_path(), timeout=10)
    try:
        con.execute(
            'CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, person TEXT NOT NULL,'
            ' email TEXT NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL, hint TEXT NOT NULL,'
            ' created_at REAL NOT NULL, used_at REAL)'
        )
        yield con
        con.commit()
    finally:
        con.close()


def _h(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def is_key(login: str) -> bool:
    return login.startswith('Bearer ' + PREFIX)


def key_of(login: str) -> tuple[str, str, str] | None:
    """(person, email, scope) for a live key, else None. Notes when it was last used."""
    if not is_key(login):
        return None
    key = _h(login[len('Bearer ') :])
    now = time.time()
    with db() as con:
        row = con.execute('SELECT person, email, scope, used_at FROM api_keys WHERE hash = ?', (key,)).fetchone()
        if not row:
            return None
        if not row[3] or now - row[3] > TOUCH_S:
            con.execute('UPDATE api_keys SET used_at = ? WHERE hash = ?', (now, key))
    return row[0], row[1], row[2]


def allows(login: str, method: str, area: str = 'data') -> bool:
    """Whether a key may make this request: the data server only, and GETs only if read-only."""
    k = key_of(login)
    if not k:
        return True  # not a key: nothing more to check here
    if area != 'data':
        return False
    return k[2] == 'full' or method.upper() in ('GET', 'HEAD')


def _signed_in(authorization: str) -> tuple[str, str]:
    """The person managing keys: a real sign-in, never a key."""
    import accounts

    if is_key(authorization):
        raise HTTPException(403, 'an API key can’t manage keys: sign in')
    return accounts.who(authorization)


def _row(r) -> dict:
    i, name, scope, hint, created, used = r
    return {'id': i, 'name': name, 'scope': scope, 'hint': hint, 'createdAt': created, 'usedAt': used}


class NewKey(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    scope: str = Field(pattern=r'^(read|full)$')


@router.get('')
def list_keys(authorization: str = Header(default=''), x_gtm_token: str = Header(default='')):
    import accounts

    accounts._site(x_gtm_token)
    pid, _ = _signed_in(authorization)
    with db() as con:
        rows = con.execute('SELECT id, name, scope, hint, created_at, used_at FROM api_keys WHERE person = ? ORDER BY created_at DESC', (pid,))
        return {'keys': [_row(r) for r in rows]}


@router.post('')
def make_key(body: NewKey, authorization: str = Header(default=''), x_gtm_token: str = Header(default='')):
    import accounts

    accounts._site(x_gtm_token)
    pid, email = _signed_in(authorization)
    key = PREFIX + secrets.token_urlsafe(32)
    kid, now = secrets.token_hex(6), time.time()
    with db() as con:
        if con.execute('SELECT COUNT(*) FROM api_keys WHERE person = ?', (pid,)).fetchone()[0] >= MAX_KEYS:
            raise HTTPException(409, f'at most {MAX_KEYS} keys: revoke one first')
        con.execute(
            'INSERT INTO api_keys (id, hash, person, email, name, scope, hint, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            (kid, _h(key), pid, email.lower(), body.name.strip(), body.scope, key[: len(PREFIX) + 4], now),
        )
    return {'key': key, **_row((kid, body.name.strip(), body.scope, key[: len(PREFIX) + 4], now, None))}


@router.delete('/{kid}')
def revoke(kid: str, authorization: str = Header(default=''), x_gtm_token: str = Header(default='')):
    import accounts

    accounts._site(x_gtm_token)
    pid, _ = _signed_in(authorization)
    with db() as con:
        n = con.execute('DELETE FROM api_keys WHERE id = ? AND person = ?', (kid, pid)).rowcount
    if not n:
        raise HTTPException(404, 'no such key')
    return {'ok': True}
