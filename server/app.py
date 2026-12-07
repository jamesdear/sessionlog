"""SessionLog's data server: each person's own database, shared gym data, and the accounts.

  GET  /health                 liveness, no auth
  GET  /gym/...                shared gym data: the gyms, their routes, zones and floor plans (gym.py)
  /session/...                 SessionLog's own sign-in: Google, an emailed code (accounts.py)
  /session/keys                API keys for programmatic access (api_keys.py)
  GET  /access                 may this login use the website (access.py)
  POST /me/sync, GET /me/database   each person's own database: synced, downloadable (me.py)
  POST /google/...             the website's lasting Google access for the sheet (google_auth.py)
  POST /feedback               a bug or an idea, from the app's button (feedback.py)
  GET  /usage                  who uses the website, when: admins only (usage.py)
  /people                      inviting people, the private and admin roles: admins only (people.py)
  POST /routes/lookup, PUT /routes   route traits (tags, votes), so a fresh install reads them once

Every endpoint but /health needs  Authorization: Bearer $GTM_TOKEN  (the site adds it; see
web/Caddyfile), or checks the site's token itself. Data lives in SQLite at $GTM_DB (default
./routes.db; /data/routes.db on Fly, on a volume).

  GTM_TOKEN=dev GTM_DEV=1 uv run uvicorn app:app --reload
"""
import hmac
import json
import os
import sqlite3
from contextlib import contextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import access
import accounts
import google_auth
import gym
import gyms
import me
import api_keys
import feedback
import people
import usage

DB = os.environ.get('GTM_DB', 'routes.db')
MAX_BATCH = 2000


class Votes(BaseModel):
    styles: dict[str, int] = {}
    holds: dict[str, int] = {}
    skills: dict[str, int] = {}


class RouteTraits(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    style: str | None = None
    styles: list[str] = []
    holds: list[str] = []
    skills: list[str] = []
    votes: Votes = Votes()
    status: str | None = None
    venue: str | None = None
    fetchedAt: int = 0  # ms since epoch, when the app read it


class Lookup(BaseModel):
    ids: list[str] = Field(max_length=MAX_BATCH)


class Upsert(BaseModel):
    routes: list[RouteTraits] = Field(max_length=MAX_BATCH)


@contextmanager
def db():
    con = sqlite3.connect(DB)
    try:
        con.execute('CREATE TABLE IF NOT EXISTS routes (id TEXT PRIMARY KEY, data TEXT NOT NULL, fetched_at INTEGER NOT NULL)')
        yield con
        con.commit()
    finally:
        con.close()


def auth(authorization: str = Header(default='')):
    token = os.environ.get('GTM_TOKEN', '')
    if not token or not hmac.compare_digest(authorization, f'Bearer {token}'):
        raise HTTPException(401, 'unauthorised')


app = FastAPI(title='SessionLog data', docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(gym.router, dependencies=[Depends(auth)])
app.include_router(gyms.router, dependencies=[Depends(auth)])  # gyms built by climbers, wiki-like (gyms.py)
app.include_router(access.router)  # checks a login against the allowlist itself
app.include_router(usage.router, dependencies=[Depends(auth)])  # admins only, on top (usage.py)
app.include_router(people.router, dependencies=[Depends(auth)])  # who may do what: admins only, on top (people.py)
app.include_router(feedback.router, dependencies=[Depends(auth)])  # bugs and ideas from the button on every screen (feedback.py)
app.include_router(google_auth.router, dependencies=[Depends(auth)])  # the site's Google access for the sheet (google_auth.py)
app.include_router(me.router, dependencies=[Depends(auth)])  # each person's own database (me.py)
app.include_router(accounts.router)  # SessionLog's own sign-in: Google, an emailed code (checks the data token itself)
app.include_router(api_keys.router)  # API keys, made and revoked with a sign-in (checks the data token itself)

try:  # other services as sources, where this server has them (not in SessionLog as published)
    import connectors
except ImportError:
    connectors = None
if connectors:
    connectors.install(app, auth)



@app.middleware('http')
async def key_scope(request: Request, call_next):
    """A read-only API key only reads, here as at the site's gate (api_keys.py)."""
    login = request.headers.get('x-login', '')
    if api_keys.is_key(login) and not api_keys.allows(login, request.method):
        return JSONResponse({'detail': 'This API key can’t do that.'}, status_code=403)
    return await call_next(request)


@app.get('/health')
def health():
    with db() as con:
        n = con.execute('SELECT COUNT(*) FROM routes').fetchone()[0]
    return {'ok': True, 'routes': n}


@app.post('/routes/lookup', dependencies=[Depends(auth)])
def lookup(q: Lookup):
    ids = list(dict.fromkeys(q.ids))
    found = {}
    with db() as con:
        for i in range(0, len(ids), 500):
            chunk = ids[i:i + 500]
            marks = ','.join('?' * len(chunk))
            for rid, data in con.execute(f'SELECT id, data FROM routes WHERE id IN ({marks})', chunk):
                found[rid] = json.loads(data)
    return {'routes': list(found.values()), 'missing': [i for i in ids if i not in found]}


@app.put('/routes', dependencies=[Depends(auth)])
def upsert(body: Upsert):
    with db() as con:
        con.executemany(
            'INSERT INTO routes (id, data, fetched_at) VALUES (?, ?, ?) '
            'ON CONFLICT(id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at '
            'WHERE excluded.fetched_at >= routes.fetched_at',
            [(r.id, r.model_dump_json(), r.fetchedAt) for r in body.routes],
        )
    return {'stored': len(body.routes)}
