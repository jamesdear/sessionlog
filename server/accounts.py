"""SessionLog's own sign-in: Google, or a code sent by email. Another service's login (where an
add-on makes one a way in) works for the site's admins only.

A sign-in gives the page a SessionLog token ("sl_…"), which it sends with every call: the
site's proxy checks it at /access (access.py), and the data server's endpoints find the person
from it (who). Only a hash of each token is kept.

Who's who (me.py): a login (provider, subject) belongs to a person. Google's subject is its
account id; email's is the address. Signing in with Google or an email code for an address
that an early external login gave opens that person's data (me.MATCH_EXTERNAL_BEFORE).

Invite-only, as before: a person gets in when any of their logins' emails is on the allowlist
(access.py). Codes go only to invited addresses; the answer is the same either way.

  POST /session/google   {credential}       a Google ID token (Sign in with Google) → token
  POST /session/email    {email}            send a code to an invited address
  POST /session/code     {email, code}      the code → token
  GET  /session/me                          who this token is: email, name, an external login linked?
  POST /session/out                         this token stops working

The site sends these with the data token in X-Gtm-Token (web/Caddyfile), checked here, so the
endpoints can't be called from anywhere else. The token itself is in Authorization.

Fly secrets: GOOGLE_WEB_CLIENT_ID (as google_auth.py), CF_ACCOUNT_ID and CF_EMAIL_TOKEN (an API
token allowed to send email, Cloudflare Email Service), MAIL_FROM (default
"SessionLog <signin@sessionlog.io>"). Without the Cloudflare ones, codes aren't sent: in a dev
run (GTM_DEV=1) they're logged instead.
"""
import hashlib
import hmac
import logging
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager

import httpx
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

log = logging.getLogger('accounts')

DAY = 86400
TOKEN_DAYS = 180  # a token lasts this long since it was last used
CODE_S = 10 * 60
CODE_TRIES = 5
SENDS_PER_HOUR = 5
RESEND_AFTER_S = 30
EMAIL = re.compile(r'^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$')

router = APIRouter(prefix='/session')


def _db_path() -> str:
    import app

    return app.DB


@contextmanager
def db():
    con = sqlite3.connect(_db_path(), timeout=10)
    try:
        con.execute(
            'CREATE TABLE IF NOT EXISTS sl_tokens (hash TEXT PRIMARY KEY, person TEXT NOT NULL, provider TEXT NOT NULL,'
            ' email TEXT, name TEXT, created_at REAL NOT NULL, used_at REAL NOT NULL)'
        )
        con.execute(
            'CREATE TABLE IF NOT EXISTS email_codes (email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires_at REAL NOT NULL,'
            ' tries INTEGER NOT NULL, sent_at REAL NOT NULL, hour_start REAL NOT NULL, hour_sends INTEGER NOT NULL)'
        )
        yield con
        con.commit()
    finally:
        con.close()


def _h(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def _site(x_gtm_token: str):
    token = os.environ.get('GTM_TOKEN', '')
    if not token or not hmac.compare_digest(x_gtm_token, token):
        raise HTTPException(401, 'unauthorised')


def invite_only() -> bool:
    """Whether only the people on the allowlist get in (access.py). INVITE_ONLY=0: everyone."""
    return os.environ.get('INVITE_ONLY', '1') != '0'


def _invited(emails: list[str]) -> bool:
    import access

    if not invite_only():
        return any(emails)
    return any(access.allowed(e) for e in emails if e)


def _issue(person: str, provider: str, email: str | None, name: str | None) -> dict:
    token = 'sl_' + secrets.token_urlsafe(32)
    now = time.time()
    with db() as con:
        con.execute(
            'INSERT INTO sl_tokens (hash, person, provider, email, name, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            (_h(token), person, provider, email, name, now, now),
        )
    return {'token': token, **_about(person, email, name)}


def _about(person: str, email: str | None, name: str | None) -> dict:
    import access
    import me

    con = sqlite3.connect(me._server_db(), timeout=10)
    try:
        me._logins(con)
        provider = access.EXTERNAL[0] if access.EXTERNAL else None
        linked = provider is not None and con.execute('SELECT 1 FROM logins WHERE person = ? AND provider = ?', (person, provider)).fetchone() is not None
    finally:
        con.close()
    # listed: may use the private integrations (access.listed), so offered them; admin: offered People and the rest
    return {'email': email, 'name': name, 'linked': linked, 'listed': access.listed(person, email), 'admin': access.is_admin(person, email)}


def session_of(login: str) -> tuple[str, str | None, str | None] | None:
    """(person, email, name) for a live SessionLog token, else None. Keeps it alive (sliding)."""
    if not login.startswith('Bearer sl_'):
        return None
    key = _h(login[len('Bearer ') :])
    now = time.time()
    with db() as con:
        row = con.execute('SELECT person, email, name, used_at FROM sl_tokens WHERE hash = ?', (key,)).fetchone()
        if not row:
            return None
        if now - row[3] > TOKEN_DAYS * DAY:
            con.execute('DELETE FROM sl_tokens WHERE hash = ?', (key,))
            return None
        if now - row[3] > DAY:
            con.execute('UPDATE sl_tokens SET used_at = ? WHERE hash = ?', (now, key))
    return row[0], row[1], row[2]


def who(login: str) -> tuple[str, str]:
    """(person, email) a call is for, from its login: a SessionLog token, an API key, or another
    service's login where one is a way in (access.EXTERNAL).
    Invited people only (403 otherwise); 401 when it isn't a login at all."""
    import access
    import me

    if not login.startswith('Bearer '):
        raise HTTPException(401, 'not signed in')
    if login.startswith('Bearer slk_'):  # an API key (api_keys.py): its person, invited still
        import api_keys

        k = api_keys.key_of(login)
        if not k:
            raise HTTPException(401, 'not a live API key')
        pid, email, _ = k
        if not _invited([email, *me.emails_of(pid)]):
            raise HTTPException(403, 'SessionLog is invite-only for now.')
        return pid, email
    if login.startswith('Bearer sl_'):
        s = session_of(login)
        if not s:
            raise HTTPException(401, 'not signed in')
        pid, email, _ = s
        if not _invited([email or '', *me.emails_of(pid)]):
            raise HTTPException(403, 'SessionLog is invite-only for now.')
        return pid, email or ''
    # another service's login, where one is a way in (access.EXTERNAL)
    if not access.EXTERNAL:
        raise HTTPException(401, 'not signed in')
    provider = access.EXTERNAL[0]
    uuid, email = access._account_of(login)
    email = email.strip().lower()
    if _invited([email]):
        return me.person_of(provider, uuid, email), email
    # an account linked to an invited person, whatever its own email
    pid = me.login_person(provider, uuid)
    if pid and _invited(me.emails_of(pid)):
        return pid, email
    raise HTTPException(403, 'SessionLog is invite-only for now.')


# ── Google ──


class Google(BaseModel):
    credential: str = Field(min_length=20, max_length=8192)


def _google_claims(credential: str) -> dict:
    """Google checks its own ID token (signature, expiry); we check it was made for us."""
    cid = os.environ.get('GOOGLE_WEB_CLIENT_ID', '')
    if not cid:
        raise HTTPException(503, 'Google sign-in isn’t set up')
    try:
        r = httpx.get('https://oauth2.googleapis.com/tokeninfo', params={'id_token': credential}, timeout=15)
    except httpx.HTTPError:
        raise HTTPException(502, 'Google unreachable')
    if r.status_code != 200:
        raise HTTPException(401, 'Google didn’t accept that sign-in')
    c = r.json()
    if c.get('aud') != cid or c.get('iss') not in ('accounts.google.com', 'https://accounts.google.com'):
        raise HTTPException(401, 'that sign-in wasn’t for SessionLog')
    if str(c.get('email_verified')).lower() != 'true' or not c.get('email') or not c.get('sub'):
        raise HTTPException(401, 'Google didn’t confirm the email address')
    if float(c.get('exp') or 0) < time.time():
        raise HTTPException(401, 'that sign-in has expired')
    return c


@router.post('/google')
def google(body: Google, x_gtm_token: str = Header(default='')):
    import me

    _site(x_gtm_token)
    c = _google_claims(body.credential)
    email = str(c['email']).strip().lower()
    name = c.get('given_name') or c.get('name')
    pid = me.person_of('google', str(c['sub']), email)
    if not _invited([email, *me.emails_of(pid)]):
        raise HTTPException(403, 'SessionLog is invite-only for now, and this account isn’t on the list.')
    log.info('session: signed in with Google')
    return _issue(pid, 'google', email, name)


# ── an emailed code ──


class EmailStart(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class EmailCode(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=6, max_length=12)


def _norm(email: str) -> str:
    e = email.strip().lower()
    if not EMAIL.match(e):
        raise HTTPException(400, 'That doesn’t look like an email address.')
    return e


def send_code(email: str, code: str):
    """Send the code (Cloudflare Email Service, REST). In a dev run without it, log it."""
    account, token = os.environ.get('CF_ACCOUNT_ID', ''), os.environ.get('CF_EMAIL_TOKEN', '')
    if not account or not token:
        if os.environ.get('GTM_DEV'):
            log.warning('session: code for %s is %s (dev: email not set up)', email, code)
            return
        raise HTTPException(503, 'Signing in by email isn’t set up yet.')
    sender = os.environ.get('MAIL_FROM', 'SessionLog <signin@sessionlog.io>')
    m = re.match(r'^(.*?)\s*<(.+)>$', sender)
    frm = {'address': m.group(2), 'name': m.group(1)} if m else sender
    text = f'Your SessionLog code is {code}\n\nIt works for 10 minutes. If you didn’t ask for it, you can ignore this email.'
    html = (
        '<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:16px;color:#010024">'
        '<p>Your SessionLog code is</p>'
        f'<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0">{code}</p>'
        '<p style="color:#515074">It works for 10 minutes. If you didn’t ask for it, you can ignore this email.</p></div>'
    )
    try:
        r = httpx.post(
            f'https://api.cloudflare.com/client/v4/accounts/{account}/email/sending/send',
            headers={'Authorization': f'Bearer {token}'},
            json={'to': email, 'from': frm, 'subject': f'{code} is your SessionLog code', 'text': text, 'html': html},
            timeout=20,
        )
    except httpx.HTTPError:
        raise HTTPException(502, 'Couldn’t send the email. Try again in a moment.')
    if r.status_code != 200 or not r.json().get('success'):
        log.warning('session: sending a code failed: %s %s', r.status_code, r.text[:300])
        raise HTTPException(502, 'Couldn’t send the email. Try again in a moment.')


@router.post('/email')
def email_start(body: EmailStart, x_gtm_token: str = Header(default='')):
    import access

    _site(x_gtm_token)
    email = _norm(body.email)
    same = {'ok': True, 'message': 'If that address is invited, a code is on its way.'}
    # invited addresses only (and one of someone's other logins' emails counts: a Google
    # account linked to an invited person, say, isn't checked here — sign in with that instead)
    if not _invited([email]):
        log.info('session: a code was asked for an address not on the list')
        return same
    now = time.time()
    with db() as con:
        row = con.execute('SELECT sent_at, hour_start, hour_sends FROM email_codes WHERE email = ?', (email,)).fetchone()
        hour_start, hour_sends = (row[1], row[2]) if row and now - row[1] < 3600 else (now, 0)
        if row and now - row[0] < RESEND_AFTER_S:
            raise HTTPException(429, 'A code was just sent. Give it a moment to arrive.')
        if hour_sends >= SENDS_PER_HOUR:
            raise HTTPException(429, 'Too many codes asked for. Try again in an hour.')
        code = f'{secrets.randbelow(1_000_000):06d}'
        con.execute(
            'INSERT OR REPLACE INTO email_codes (email, hash, expires_at, tries, sent_at, hour_start, hour_sends) VALUES (?, ?, ?, 0, ?, ?, ?)',
            (email, _h(email + ':' + code), now + CODE_S, now, hour_start, hour_sends + 1),
        )
    send_code(email, code)
    return same


@router.post('/code')
def email_code(body: EmailCode, x_gtm_token: str = Header(default='')):
    import me

    _site(x_gtm_token)
    email = _norm(body.email)
    code = re.sub(r'\D', '', body.code)
    wrong = HTTPException(401, 'That code isn’t right, or it’s run out. Ask for a new one.')
    with db() as con:
        row = con.execute('SELECT hash, expires_at, tries FROM email_codes WHERE email = ?', (email,)).fetchone()
        if not row or row[1] < time.time() or row[2] >= CODE_TRIES:
            raise wrong
        if not hmac.compare_digest(row[0], _h(email + ':' + code)):
            con.execute('UPDATE email_codes SET tries = tries + 1 WHERE email = ?', (email,))
            con.commit()
            raise wrong
        con.execute('DELETE FROM email_codes WHERE email = ?', (email,))
    pid = me.person_of('email', email, email)
    if not _invited([email, *me.emails_of(pid)]):
        raise HTTPException(403, 'SessionLog is invite-only for now.')
    log.info('session: signed in with an emailed code')
    return _issue(pid, 'email', email, None)


# ── the token ──


@router.get('/me')
def whoami(authorization: str = Header(default=''), x_gtm_token: str = Header(default='')):
    _site(x_gtm_token)
    s = session_of(authorization)
    if not s:
        raise HTTPException(401, 'not signed in')
    return _about(*s)


@router.post('/out')
def sign_out(authorization: str = Header(default=''), x_gtm_token: str = Header(default='')):
    _site(x_gtm_token)
    if authorization.startswith('Bearer sl_'):
        with db() as con:
            con.execute('DELETE FROM sl_tokens WHERE hash = ?', (_h(authorization[len('Bearer ') :]),))
    return {'ok': True}
