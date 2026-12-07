"""Shared gym data: what every climber at a gym sees the same (routes, zones, the venue's page,
the grade table, floor-plan SVGs), kept here so every device reads one copy.

  GET /gym/grades
  GET /gym/venues                           the gyms (the list to choose from)
  GET /gym/venues/{id}
  GET /gym/venues/{id}/routes?climb_type=BOULDER|SPORT
  GET /gym/venues/{id}/zones
  GET /gym/maps/{id}.svg

Same auth as the rest (Bearer $GTM_TOKEN). Where gym data also comes from another service
(UPSTREAM, set by an add-on), its gyms go only to the callers it serves (UPSTREAM.serves), and a
copy older than its TTL is refreshed from there, a stale copy served if that fails. Otherwise what's here is served as it is. Gyms built by climbers
(gyms.py) are served from here always, in the same shapes; without another service the grade
table is SessionLog's own (grades.py).

Nothing personal is stored: a source hands over only what every climber at the gym sees the same.
"""
import json
import os
import re
import sqlite3
import threading
import time
from collections import defaultdict
from contextlib import contextmanager
from typing import Protocol

from fastapi import APIRouter, HTTPException, Query, Request, Response

import grades as grades_table
import gyms

MIN, HOUR, DAY = 60, 3600, 86400
TTL = {'routes': 5 * MIN, 'zones': HOUR, 'venue': 6 * HOUR, 'grades': 7 * DAY, 'map': 7 * DAY}

ID = re.compile(r'^[0-9a-fA-F-]{8,64}$')

router = APIRouter(prefix='/gym')
_locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)


def _db_path() -> str:
    import app  # the DB path lives in app.py (tests point it at a temp file)

    return app.DB


@contextmanager
def db():
    con = sqlite3.connect(_db_path())
    try:
        con.execute('CREATE TABLE IF NOT EXISTS gym (key TEXT PRIMARY KEY, body BLOB NOT NULL, type TEXT NOT NULL, fetched_at REAL NOT NULL)')
        yield con
        con.commit()
    finally:
        con.close()


def _read(key: str):
    with db() as con:
        return con.execute('SELECT body, type, fetched_at FROM gym WHERE key = ?', (key,)).fetchone()


def _write(key: str, body: bytes, ctype: str):
    with db() as con:
        con.execute(
            'INSERT INTO gym (key, body, type, fetched_at) VALUES (?, ?, ?, ?) '
            'ON CONFLICT(key) DO UPDATE SET body = excluded.body, type = excluded.type, fetched_at = excluded.fetched_at',
            (key, body, ctype, time.time()),
        )


class Upstream(Protocol):
    """Where gym data comes from besides here: paths as under /gym."""

    def serves(self, request: Request) -> bool: ...  # whether this caller is given its gyms
    def json(self, path: str, request: Request) -> bytes: ...  # with anything personal taken out
    def svg(self, map_id: str) -> bytes: ...


# set by an add-on where gym data also comes from another service (app.py); none by default
UPSTREAM: Upstream | None = None


def _upstream(request: Request) -> bool:
    """Whether this caller gets the other service's gyms (stored copies included), not just ours."""
    return bool(UPSTREAM) and UPSTREAM.serves(request)


def _not_here():
    raise HTTPException(404, 'not here')


def _json(path: str, request: Request):
    def fetch() -> tuple[bytes, str]:
        if not UPSTREAM:
            raise HTTPException(404, 'not here')
        body = UPSTREAM.json(path, request)
        return body, 'application/json'

    return fetch


def _svg(map_id: str):
    def fetch() -> tuple[bytes, str]:
        if not UPSTREAM:
            raise HTTPException(404, 'not here')
        return UPSTREAM.svg(map_id), 'image/svg+xml'

    return fetch


def _cached(key: str, kind: str, fetch) -> Response:
    """Serve the stored copy while fresh; otherwise refetch (one at a time per key), falling back to stale."""
    row = _read(key)
    if row and time.time() - row[2] < TTL[kind]:
        return Response(row[0], media_type=row[1], headers={'X-Cache': 'hit'})
    with _locks[key]:
        row = _read(key)  # someone else may have just refreshed it
        if row and time.time() - row[2] < TTL[kind]:
            return Response(row[0], media_type=row[1], headers={'X-Cache': 'hit'})
        try:
            body, ctype = fetch()
        except (HTTPException, OSError):
            if row:
                return Response(row[0], media_type=row[1], headers={'X-Cache': 'stale'})
            raise
        _write(key, body, ctype)
        return Response(body, media_type=ctype, headers={'X-Cache': 'miss'})


def _id(v: str) -> str:
    if not ID.match(v):
        raise HTTPException(400, 'bad id')
    return v


@router.get('/grades')
def grades(request: Request):
    if not _upstream(request):
        return grades_table.TABLE
    return _cached('grades', 'grades', _json('/grades', request))


@router.get('/venues')
def venues(request: Request):
    ours = gyms.venue_list()
    if not _upstream(request):
        return {'metadata': {'count': len(ours), 'next': None, 'previous': None}, 'data': ours}
    try:
        r = _cached('venues', 'venue', _json('/venues', request))
    except HTTPException:
        return {'metadata': {'count': len(ours), 'next': None, 'previous': None}, 'data': ours}
    j = json.loads(r.body)
    j['data'] = [*(j.get('data') or []), *ours]
    return Response(json.dumps(j, separators=(',', ':')), media_type='application/json', headers={'X-Cache': r.headers.get('X-Cache', '')})


@router.get('/venues/{venue}')
def venue(venue: str, request: Request):
    v = _id(venue)
    if gyms.is_ours(v):
        return gyms.venue_detail(v)
    if not _upstream(request):
        _not_here()
    return _cached(f'venue:{v}', 'venue', _json(f'/venues/{v}', request))


@router.get('/venues/{venue}/routes')
def routes(venue: str, request: Request, climb_type: str = Query(pattern='^(BOULDER|SPORT)$')):
    v = _id(venue)
    if gyms.is_ours(v):
        return gyms.routes_of(v, climb_type)
    if not _upstream(request):
        _not_here()
    return _cached(f'routes:{v}:{climb_type}', 'routes', _json(f'/venues/{v}/routes?climb_type={climb_type}', request))


@router.get('/venues/{venue}/zones')
def zones(venue: str, request: Request):
    v = _id(venue)
    if gyms.is_ours(v):
        return gyms.zones_of(v)
    if not _upstream(request):
        _not_here()
    return _cached(f'zones:{v}', 'zones', _json(f'/venues/{v}/zones', request))


@router.get('/maps/{map_id}.svg')
def map_svg(map_id: str, request: Request):
    m = _id(map_id)
    built = gyms.map_svg(m)
    if built:
        return built
    if not _upstream(request):
        _not_here()
    return _cached(f'map:{m}', 'map', _svg(m))
