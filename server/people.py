"""Who may do what, for admins to change from Account → People (access.py has the rules).

  GET    /people            everyone invited or with a role: {email, invited, private, admin, fixed}
                            (fixed: an admin by $ADMINS, which only the server's secrets change)
  POST   /people            {email, private?, admin?}  invite someone, and set their roles; a
                            role left out stays as it is
  DELETE /people/{email}    uninvite them and take their roles

Admins only, by the caller's login (X-Login, passed on by the site): a sign-in, or an admin's API
key (a read-only one only reads, api_keys.py). The data token is checked on top (app.py).
"""
import re
import time

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

import access

router = APIRouter()
EMAIL = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


class Change(BaseModel):
    email: str = Field(max_length=254)
    private: bool | None = None
    admin: bool | None = None


def _email(raw: str) -> str:
    e = raw.strip().lower()
    if not EMAIL.match(e):
        raise HTTPException(422, 'that isn’t an email address')
    return e


def _people() -> dict:
    import accounts

    fixed = access.env_admins()
    with access.db() as con:
        invited = {e.lower(): at for e, at in con.execute('SELECT email, added_at FROM allowlist')}
        roles: dict[str, set[str]] = {}
        for e, r in con.execute('SELECT email, role FROM roles'):
            roles.setdefault(e.lower(), set()).add(r)
    people = [
        {
            'email': e,
            'invited': e in invited,
            'addedAt': invited.get(e),
            'private': 'private' in roles.get(e, ()),
            'admin': 'admin' in roles.get(e, ()) or e in fixed,
            'fixed': e in fixed,
        }
        for e in sorted({*invited, *roles, *fixed})
    ]
    return {'inviteOnly': accounts.invite_only(), 'people': people}


@router.get('/people')
def people(x_login: str = Header(default='')):
    access.require_admin(x_login)
    return _people()


@router.post('/people')
def change(body: Change, x_login: str = Header(default='')):
    access.require_admin(x_login)
    e = _email(body.email)
    now = time.time()
    with access.db() as con:
        con.execute('INSERT OR IGNORE INTO allowlist (email, added_at) VALUES (?, ?)', (e, now))
        for role, on in (('private', body.private), ('admin', body.admin)):
            if on is True:
                con.execute('INSERT OR IGNORE INTO roles (email, role, added_at) VALUES (?, ?, ?)', (e, role, now))
            elif on is False:
                con.execute('DELETE FROM roles WHERE email = ? AND role = ?', (e, role))
    return _people()


@router.delete('/people/{email}')
def remove(email: str, x_login: str = Header(default='')):
    access.require_admin(x_login)
    e = _email(email)
    if e in access.env_admins():
        raise HTTPException(409, 'an admin by the server’s settings ($ADMINS) stays')
    with access.db() as con:
        con.execute('DELETE FROM allowlist WHERE email = ?', (e,))
        con.execute('DELETE FROM roles WHERE email = ?', (e,))
    return _people()
