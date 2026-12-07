"""Google access for the website's sheet sync, kept here so it doesn't run out every hour.

A web page on its own only ever gets an hour of Google access, and renewing it opens a pop-up
that browsers block unless you've just clicked. So the page signs in once with Google's code
flow (a pop-up, from a click) and hands the one-time code here. This server swaps it, with the
app's client secret, for a refresh token, keeps that (encrypted) and gives the page a fresh
hour's access whenever it asks. The grant is the app's only scope, drive.file: the files the
app made itself (its SessionLog sheet) and nothing else in the Drive.

Every call comes through the site (/data, web/Caddyfile): the data token proves that, and the
person is the owner of the login the site passes on (X-Login), so one
person's grant is never handed to another.

  POST /google/connect     {code}  → {access_token, expires_in, email}
  POST /google/token               → {access_token, expires_in, email}; 404 when not connected
  POST /google/disconnect          forgets the grant (see disconnect)

Fly secrets: GOOGLE_WEB_CLIENT_ID, GOOGLE_WEB_CLIENT_SECRET (the "SessionLog web" OAuth client),
GOOGLE_TOKEN_KEY (a Fernet key: refresh tokens are stored encrypted with it).
"""
import logging
import os
import sqlite3
import time
from contextlib import contextmanager

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

TOKEN_URL = 'https://oauth2.googleapis.com/token'
REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'
DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file'

router = APIRouter(prefix='/google')
log = logging.getLogger('uvicorn.error')

# access tokens in hand, by person: (token, expires_at, email)
_live: dict[str, tuple[str, float, str | None]] = {}


def _db_path() -> str:
    import app

    return app.DB


@contextmanager
def db():
    con = sqlite3.connect(_db_path(), timeout=10)
    try:
        con.execute('CREATE TABLE IF NOT EXISTS google_grants (person TEXT PRIMARY KEY, refresh TEXT NOT NULL, email TEXT, at REAL NOT NULL)')
        yield con
        con.commit()
    finally:
        con.close()


def _fernet() -> Fernet:
    key = os.environ.get('GOOGLE_TOKEN_KEY', '')
    if not key:
        raise HTTPException(503, 'google sign-in not set up')
    return Fernet(key.encode())


def _client() -> tuple[str, str]:
    cid, secret = os.environ.get('GOOGLE_WEB_CLIENT_ID', ''), os.environ.get('GOOGLE_WEB_CLIENT_SECRET', '')
    if not cid or not secret:
        raise HTTPException(503, 'google sign-in not set up')
    return cid, secret


def _person(x_login: str) -> str:
    import access

    import accounts

    if not x_login.startswith('Bearer '):
        raise HTTPException(401, 'not signed in')
    return accounts.who(x_login)[1].lower()


def _answer(person: str, token: str, expires_in: int, email: str | None) -> dict:
    _live[person] = (token, time.time() + expires_in, email)
    return {'access_token': token, 'expires_in': expires_in, 'email': email}


class Code(BaseModel):
    code: str = Field(min_length=1, max_length=2048)


@router.post('/connect')
def connect(body: Code, x_login: str = Header(default='')):
    person = _person(x_login)
    cid, secret = _client()
    try:
        r = httpx.post(
            TOKEN_URL,
            data={'code': body.code, 'client_id': cid, 'client_secret': secret, 'redirect_uri': 'postmessage', 'grant_type': 'authorization_code'},
            timeout=20,
        )
    except httpx.HTTPError:
        raise HTTPException(502, 'google unreachable')
    j = r.json() if r.headers.get('content-type', '').startswith('application/json') else {}
    if r.status_code != 200 or 'access_token' not in j:
        log.warning('google connect refused: %s %s', r.status_code, j.get('error'))
        raise HTTPException(400, j.get('error_description') or j.get('error') or 'google refused the sign-in')
    if DRIVE_FILE not in str(j.get('scope', '')):
        raise HTTPException(400, 'SessionLog needs permission to create its sheet in your Drive.')
    if not j.get('refresh_token'):
        log.warning('google connect gave no refresh token')
        # Google gives one only on a consent screen; the page always asks with prompt=consent
        raise HTTPException(400, 'Google gave no lasting access. Connect again and allow it.')
    email = None
    try:
        u = httpx.get(USERINFO_URL, headers={'Authorization': f"Bearer {j['access_token']}"}, timeout=20)
        email = u.json().get('email') if u.status_code == 200 else None
    except httpx.HTTPError:
        pass
    with db() as con:
        con.execute(
            'INSERT INTO google_grants (person, refresh, email, at) VALUES (?, ?, ?, ?) '
            'ON CONFLICT (person) DO UPDATE SET refresh = excluded.refresh, email = excluded.email, at = excluded.at',
            (person, _fernet().encrypt(j['refresh_token'].encode()).decode(), email, time.time()),
        )
    return _answer(person, j['access_token'], int(j.get('expires_in', 3600)), email)


def _grant(person: str) -> tuple[str, str | None] | None:
    with db() as con:
        row = con.execute('SELECT refresh, email FROM google_grants WHERE person = ?', (person,)).fetchone()
    if not row:
        return None
    try:
        return _fernet().decrypt(row[0].encode()).decode(), row[1]
    except InvalidToken:
        return None


def _forget(person: str):
    _live.pop(person, None)
    with db() as con:
        con.execute('DELETE FROM google_grants WHERE person = ?', (person,))


@router.post('/token')
def token(x_login: str = Header(default='')):
    person = _person(x_login)
    hit = _live.get(person)
    if hit and hit[1] - time.time() > 300:
        return {'access_token': hit[0], 'expires_in': int(hit[1] - time.time()), 'email': hit[2]}
    g = _grant(person)
    if not g:
        raise HTTPException(404, 'not connected')
    refresh, email = g
    cid, secret = _client()
    try:
        r = httpx.post(TOKEN_URL, data={'refresh_token': refresh, 'client_id': cid, 'client_secret': secret, 'grant_type': 'refresh_token'}, timeout=20)
    except httpx.HTTPError:
        raise HTTPException(502, 'google unreachable')
    j = r.json() if r.headers.get('content-type', '').startswith('application/json') else {}
    if r.status_code == 400 and j.get('error') == 'invalid_grant':
        _forget(person)  # revoked in the Google account, or expired: it has to be connected again
        raise HTTPException(404, 'not connected')
    if r.status_code != 200 or 'access_token' not in j:
        raise HTTPException(502, 'google refused to renew')
    return _answer(person, j['access_token'], int(j.get('expires_in', 3600)), email)


@router.post('/disconnect')
def disconnect(x_login: str = Header(default='')):
    """Forget the grant. Not revoked with Google: revoking takes a moment to settle, and a
    sign-in straight after (switching the sheet off and on) got a code Google then refused,
    so it took two goes. Forgotten here, the grant is unusable: nothing else holds it. It stays
    listed in the Google account until removed there, and a new link replaces it."""
    _forget(_person(x_login))
    return {'ok': True}
