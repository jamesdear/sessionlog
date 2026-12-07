"""Who may use the website: an allowlist of emails, kept in the database (table `allowlist`),
never in the repo. With INVITE_ONLY=0 everyone who signs in may (accounts._invited).

On top of that, roles (table `roles`, by email):
  private   the private integrations: the site's relays to other services (OUTSIDE), a Griptonite
            login as a way in, linking Griptonite, 8a.nu (connectors.py). Admins have it too.
  admin     Site activity, Reports, gym claims, and People (people.py): inviting people, giving
            and taking roles. $ADMINS (emails, comma-separated) are admins always, whatever the table
            says, so the owner can't be locked out.

  GET /access    the site's proxy asks this before passing on any request (web/Caddyfile).
                 It sends the visitor's login as is (a SessionLog token, an API key, or another
                 service's login where one is a way in: EXTERNAL) and gets 200 if its email is
                 on the list, 403 {"error": "not_invited"} if not, 401 if it isn't a login. An
                 external login's email is remembered for a few minutes; the list itself is read
                 every time, so removing someone takes effect at once. An empty list lets nobody in.

Admins edit both from Account → People. Or on the server (python is on the image's PATH), e.g. on Fly:

  fly ssh console -a <data app> -C "python access.py add someone@example.com"
  fly ssh console -a <data app> -C "python access.py remove someone@example.com"
  fly ssh console -a <data app> -C "python access.py grant private someone@example.com"
  fly ssh console -a <data app> -C "python access.py revoke private someone@example.com"
  fly ssh console -a <data app> -C "python access.py list"
"""
import hashlib
import sqlite3
import sys
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import JSONResponse

import usage

ROLES = ('private', 'admin')
REMEMBER = 5 * 60  # seconds an external login's email is trusted before asking again

# Another service whose logins are a way in: (provider, account_of), where account_of(login)
# gives (its account id, email) or raises HTTPException 401. Set by an add-on (app.py); none by default.
EXTERNAL: tuple[str, Callable[[str], tuple[str, str]]] | None = None

# areas (X-SessionLog-Area) the site relays to another service, for the people on the list only
# (listed), even when everyone may sign in. Set by an add-on along with the relays; none by default.
OUTSIDE: set[str] = set()

router = APIRouter()
_accounts: dict[str, tuple[str, str, float]] = {}  # sha256(login) -> (account uuid, email, until)
_lock = threading.Lock()


def _db_path() -> str:
    import app  # the DB path lives in app.py (tests point it at a temp file)

    return app.DB


@contextmanager
def db(path: str | None = None):
    con = sqlite3.connect(path or _db_path())
    try:
        con.execute('CREATE TABLE IF NOT EXISTS allowlist (email TEXT PRIMARY KEY COLLATE NOCASE, added_at REAL NOT NULL)')
        con.execute(
            'CREATE TABLE IF NOT EXISTS roles (email TEXT NOT NULL COLLATE NOCASE, role TEXT NOT NULL,'
            ' added_at REAL NOT NULL, PRIMARY KEY (email, role))'
        )
        yield con
        con.commit()
    finally:
        con.close()


def allowed(email: str) -> bool:
    with db() as con:
        return con.execute('SELECT 1 FROM allowlist WHERE email = ?', (email.strip(),)).fetchone() is not None


def env_admins() -> set[str]:
    """$ADMINS: admins always, whatever the table says."""
    import os

    return {e.strip().lower() for e in os.environ.get('ADMINS', '').split(',') if e.strip()}


def with_role(role: str) -> set[str]:
    """Every email with this role (lower case). Admins: the table's and $ADMINS."""
    with db() as con:
        found = {e.lower() for (e,) in con.execute('SELECT email FROM roles WHERE role = ?', (role,))}
    return found | env_admins() if role == 'admin' else found


def _emails(person: str | None, email: str | None) -> set[str]:
    import me

    return {e.strip().lower() for e in [email or '', *(me.emails_of(person) if person else [])] if e.strip()}


def is_admin(person: str | None, email: str | None) -> bool:
    """Whether this person is an admin, by the email they came with or any of theirs."""
    return bool(_emails(person, email) & with_role('admin'))


def listed(person: str | None, email: str | None) -> bool:
    """Whether this person may use the private integrations (role private, or admin), by the
    email they came with or any of theirs. Unlike signing in, this doesn't open up with
    INVITE_ONLY=0."""
    mine = _emails(person, email)
    return bool(mine & (with_role('private') | with_role('admin')))


def require_admin(login: str):
    """403 unless the login (X-Login) is an admin's: a sign-in, or an admin's API key."""
    import accounts

    if not login.startswith('Bearer '):
        raise HTTPException(403, 'admins only')
    pid, email = accounts.who(login)
    if not is_admin(pid, email):
        raise HTTPException(403, 'admins only')
    return pid, email


def _email_of(login: str) -> str:
    """The email of the external account a login belongs to."""
    return _account_of(login)[1]


def _account_of(login: str) -> tuple[str, str]:
    """(account id, email) of the external account a login belongs to (EXTERNAL); 401 if there's
    no such service here, or it doesn't know the login."""
    if not EXTERNAL:
        raise HTTPException(401, 'not signed in')
    key = hashlib.sha256(login.encode()).hexdigest()
    now = time.time()
    with _lock:
        hit = _accounts.get(key)
        if hit and hit[2] > now:
            return hit[0], hit[1]
    uuid, email = EXTERNAL[1](login)
    with _lock:
        if len(_accounts) > 10_000:
            _accounts.clear()
        _accounts[key] = (uuid, email, now + REMEMBER)
    return uuid, email


@router.get('/access')
def access(
    authorization: str = Header(default=''),
    x_sessionlog_area: str = Header(default=''),
    x_forwarded_uri: str = Header(default=''),
    x_forwarded_method: str = Header(default='GET'),
):
    if not authorization.startswith('Bearer '):
        raise HTTPException(401, 'not signed in')
    import accounts
    import api_keys

    # an API key: the data server only, and GETs only if it's read-only (api_keys.py)
    if api_keys.is_key(authorization) and not api_keys.allows(authorization, x_forwarded_method, x_sessionlog_area):
        return JSONResponse({'error': 'key_scope', 'message': 'This API key can’t do that.'}, status_code=403)

    pid = None
    try:
        pid, email = accounts.who(authorization)  # SessionLog's own token, an API key, or an external login
        ok = True
    except HTTPException as e:
        if e.status_code != 403:
            raise
        email, ok = (_email_of(authorization) if not authorization.startswith(('Bearer sl_', 'Bearer slk_')) else ''), False
    outside = ok and x_sessionlog_area in OUTSIDE and not listed(pid, email)
    # counted for the owner's Site activity page (usage.py); the site says which proxy asked
    usage.record(email, usage.area_of(x_sessionlog_area, x_forwarded_uri), ok and not outside)
    if outside:
        return JSONResponse({'error': 'not_listed', 'message': 'That isn’t open to everyone yet.'}, status_code=403)
    if not ok:
        return JSONResponse({'error': 'not_invited', 'message': 'SessionLog is invite-only for now.'}, status_code=403)
    return {'ok': True}


def main(argv: list[str]) -> int:
    import os

    path = os.environ.get('GTM_DB', 'routes.db')
    cmd, *rest = argv or ['list']
    with db(path) as con:
        if cmd == 'add' and rest:
            for e in rest:
                con.execute('INSERT OR IGNORE INTO allowlist (email, added_at) VALUES (?, ?)', (e.strip(), time.time()))
        elif cmd == 'remove' and rest:
            for e in rest:
                con.execute('DELETE FROM allowlist WHERE email = ?', (e.strip(),))
                con.execute('DELETE FROM roles WHERE email = ?', (e.strip(),))
        elif cmd == 'grant' and len(rest) > 1 and rest[0] in ROLES:
            for e in rest[1:]:  # a role comes with an invite
                con.execute('INSERT OR IGNORE INTO allowlist (email, added_at) VALUES (?, ?)', (e.strip(), time.time()))
                con.execute('INSERT OR IGNORE INTO roles (email, role, added_at) VALUES (?, ?, ?)', (e.strip(), rest[0], time.time()))
        elif cmd == 'revoke' and len(rest) > 1 and rest[0] in ROLES:
            for e in rest[1:]:
                con.execute('DELETE FROM roles WHERE email = ? AND role = ?', (e.strip(), rest[0]))
        elif cmd != 'list':
            print('usage: python access.py add|remove EMAIL... | grant|revoke private|admin EMAIL... | list')
            return 2
        roles: dict[str, list[str]] = {}
        for e, r in con.execute('SELECT email, role FROM roles ORDER BY role'):
            roles.setdefault(e.lower(), []).append(r)
        for (e,) in con.execute('SELECT email FROM allowlist ORDER BY email'):
            print(e, *roles.pop(e.lower(), []))
        for e, rs in sorted(roles.items()):
            print(e, *rs, '(not invited)')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
