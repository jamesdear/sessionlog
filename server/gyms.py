"""Gyms built by climbers: a gym's page, zones, routes and floor plans, made and kept up to date
by anyone who climbs there, like a wiki. Read through the same /gym paths as any gym (gym.py),
in the same shapes, so the app doesn't need to know where a gym came from.

  POST  /gym/venues                      a new gym                {name, city?, country?, ...}
  PATCH /gym/venues/{gym}                its page
  POST  /gym/venues/{gym}/zones          a zone (a wall, an area) {name, color?, climb_type}
  PATCH /gym/zones/{zone}
  POST  /gym/venues/{gym}/routes         a route, or {routes: [...]} for many at once
  PATCH /gym/routes/{route}              any of its fields; {status: 'STRIPPED'} takes it down
  PUT   /gym/venues/{gym}/maps/{map}     a floor plan (an SVG, checked: drawing only)
  GET   /gym/venues/{gym}/history        every change, newest first
  POST  /gym/edits/{seq}/undo            puts back what a change replaced, as a new change
  POST  /gym/venues/{gym}/claim          "this is our gym": for an admin to verify
  GET   /gym/claims                      claims to verify (admins)
  POST  /gym/claims/{claim}/verify       (admins)

Every write needs a signed-in climber (X-Login, as everywhere: accounts.who) and is kept in the
history, with what it replaced, so a bad change is one undo away for anyone. Nothing is ever
deleted: a route comes down (STRIPPED) and can go back up; a zone or floor plan is hidden
({removed: true}) and can come back; a gym can't be removed at all.

A gym that claims its page and is verified gets its changes marked as the gym's, and its page
says so. It gets nothing else: it can't lock the page, delete it, or undo climbers out of it
any more than anyone can. The gym data is shared under ODbL (DATA_LICENSE.md).
"""
import json
import re
import sqlite3
import time
import uuid
from contextlib import contextmanager

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError

import grades

router = APIRouter(prefix='/gym')

CLIMB_TYPES = ('BOULDER', 'SPORT')
MAX_ROUTES = 5000  # routes a gym can have up, at once
MAX_SVG = 512 * 1024
COLOR = re.compile(r'^#[0-9a-fA-F]{6}$')


def _db_path() -> str:
    import app  # the DB path lives in app.py (tests point it at a temp file)

    return app.DB


@contextmanager
def db():
    con = sqlite3.connect(_db_path())
    try:
        con.executescript(
            """
            CREATE TABLE IF NOT EXISTS cg_thing (kind TEXT NOT NULL, id TEXT NOT NULL, gym TEXT NOT NULL, body TEXT NOT NULL,
                updated_at REAL NOT NULL, PRIMARY KEY (kind, id));
            CREATE INDEX IF NOT EXISTS cg_thing_gym ON cg_thing (gym, kind);
            CREATE TABLE IF NOT EXISTS cg_edit (seq INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, person TEXT NOT NULL,
                by_gym INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, gym TEXT NOT NULL, before TEXT, after TEXT NOT NULL,
                undoes INTEGER);
            CREATE INDEX IF NOT EXISTS cg_edit_gym ON cg_edit (gym, seq);
            CREATE TABLE IF NOT EXISTS cg_claim (id INTEGER PRIMARY KEY AUTOINCREMENT, gym TEXT NOT NULL, person TEXT NOT NULL,
                email TEXT NOT NULL, note TEXT NOT NULL, at REAL NOT NULL, verified_at REAL, verified_by TEXT);
            """
        )
        yield con
        con.commit()
    finally:
        con.close()


# ── things and their history ───────────────────────────────────────────────


def _get(con, kind: str, id: str) -> dict | None:
    row = con.execute('SELECT body FROM cg_thing WHERE kind = ? AND id = ?', (kind, id)).fetchone()
    return json.loads(row[0]) if row else None


def _all(con, kind: str, gym: str) -> list[dict]:
    return [json.loads(b) for (b,) in con.execute('SELECT body FROM cg_thing WHERE gym = ? AND kind = ? ORDER BY rowid', (gym, kind))]


def _by_gym(con, gym: str, person: str) -> bool:
    return bool(con.execute('SELECT 1 FROM cg_claim WHERE gym = ? AND person = ? AND verified_at IS NOT NULL', (gym, person)).fetchone())


def _put(con, kind: str, id: str, gym: str, body: dict, person: str, undoes: int | None = None) -> dict:
    before = _get(con, kind, id)
    if before == body:
        return body
    now = time.time()
    con.execute(
        'INSERT INTO cg_thing (kind, id, gym, body, updated_at) VALUES (?, ?, ?, ?, ?) '
        'ON CONFLICT(kind, id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at',
        (kind, id, gym, json.dumps(body), now),
    )
    con.execute(
        'INSERT INTO cg_edit (at, person, by_gym, kind, id, gym, before, after, undoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        (now, person, int(_by_gym(con, gym, person)), kind, id, gym, json.dumps(before) if before else None, json.dumps(body), undoes),
    )
    return body


def is_ours(gym: str) -> bool:
    with db() as con:
        return _get(con, 'gym', gym) is not None


def _who(login: str) -> tuple[str, str]:
    import accounts

    return accounts.who(login)


# ── the shapes /gym serves (as app/src/api/types.ts) ────────────────────────


def _verified(con, gym: str) -> bool:
    return bool(con.execute('SELECT 1 FROM cg_claim WHERE gym = ? AND verified_at IS NOT NULL', (gym,)).fetchone())


def _venue(con, g: dict) -> dict:
    routes = [r for r in _all(con, 'route', g['uuid']) if r['status'] == 'ACTIVE']
    types = sorted({r['climb_type'] for r in routes} | set(g.get('climb_types') or []))
    return {
        'uuid': g['uuid'],
        'name': g['name'],
        'logo': None,
        'description': g.get('description'),
        'city': g.get('city'),
        'country': g.get('country'),
        'coords': g.get('coords'),
        'climb_types': types or ['BOULDER'],
        'last_selection_timestamp': None,
        'hidden': False,
        'is_retired': False,
        'community': True,
        'verified': _verified(con, g['uuid']),
    }


def venue_list() -> list[dict]:
    with db() as con:
        return [_venue(con, json.loads(b)) for (b,) in con.execute("SELECT body FROM cg_thing WHERE kind = 'gym' ORDER BY updated_at DESC")]


def venue_detail(gym: str) -> dict:
    with db() as con:
        g = _get(con, 'gym', gym)
        if not g:
            raise HTTPException(404, 'no such gym')
        maps = [m for m in _all(con, 'map', gym) if not m.get('removed')]
        routes = [r for r in _all(con, 'route', gym) if r['status'] == 'ACTIVE']
        return {
            **_venue(con, g),
            'maps': [
                {**{k: m[k] for k in ('uuid', 'name', 'width', 'height')}, 'available': True, 'routes_count': sum(r.get('map') == m['uuid'] for r in routes)}
                for m in maps
            ],
            'stats': {'routes_count': len(routes), 'circuits_count': len({r['circuit']['name'] for r in routes if r.get('circuit')})},
            'cover_media': None,
            'opening_times_text': g.get('opening_times_text'),
            'facilities': g.get('facilities'),
            'boulder_grade_system': g.get('boulder_grade_system') or 'HUECO',
            'sport_grade_system': g.get('sport_grade_system') or 'FRENCH',
            'location_info': g.get('location_info'),
        }


def _paged(data: list) -> dict:
    return {'metadata': {'count': len(data), 'next': None, 'previous': None}, 'data': data}


def routes_of(gym: str, climb_type: str) -> dict:
    with db() as con:
        zones = {z['uuid']: z for z in _all(con, 'zone', gym)}
        out = []
        for r in _all(con, 'route', gym):
            if r['climb_type'] != climb_type:
                continue
            z = zones.get(r.get('zone') or '')
            out.append({**r, 'zone': {'uuid': z['uuid'], 'name': z['name']} if z else None})
        return _paged(out)


def zones_of(gym: str) -> dict:
    with db() as con:
        routes = [r for r in _all(con, 'route', gym) if r['status'] == 'ACTIVE']
        return _paged(
            [{**z, 'routes_count': sum(r.get('zone') == z['uuid'] for r in routes)} for z in _all(con, 'zone', gym) if not z.get('removed')]
        )


def map_svg(map_id: str) -> Response | None:
    with db() as con:
        m = _get(con, 'map', map_id)
    if not m:
        return None
    return Response(
        m['svg'],
        media_type='image/svg+xml',
        # drawn by climbers: never run anything in it, even opened on its own
        headers={'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff'},
    )


# ── writing ────────────────────────────────────────────────────────────────

Text = lambda n: Field(default=None, max_length=n)  # noqa: E731


class GymIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Text(4000)
    city: str | None = Text(120)
    country: str | None = Text(120)
    coords: dict[str, float] | None = None
    climb_types: list[str] | None = None
    boulder_grade_system: str | None = Text(20)
    sport_grade_system: str | None = Text(20)
    opening_times_text: list[str] | None = None
    facilities: list[str] | None = None
    location_info: str | None = Text(1000)


class ZoneIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    color: str | None = Text(7)
    climb_type: str | None = None
    removed: bool | None = None


class RouteIn(BaseModel):
    name: str | None = Text(120)
    colors: str | None = Text(7)
    zone: str | None = Text(64)
    circuit: str | None = Text(60)
    circuit_color: str | None = Text(7)
    climb_type: str | None = None
    grade_value: str | None = Text(12)
    grade_system: str | None = Text(20)
    description: str | None = Text(2000)
    setters: list[str] | None = None
    styles: list[str] | None = None
    holds: list[str] | None = None
    start_time: str | None = Text(40)
    scheduled_end_time: str | None = Text(40)
    height: float | None = None
    tag: int | None = None
    map: str | None = Text(64)
    map_position: dict[str, float] | None = None
    status: str | None = None


class Routes(BaseModel):
    routes: list[RouteIn] = Field(max_length=1000)


class MapIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    svg: str = Field(max_length=MAX_SVG)
    removed: bool = False


class ClaimIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)


def _set(body: dict, patch: BaseModel):
    body.update(patch.model_dump(exclude_unset=True))


def _check_gym(g: dict):
    if not g.get('name'):
        raise HTTPException(400, 'a gym needs a name')
    for t in g.get('climb_types') or []:
        if t not in CLIMB_TYPES:
            raise HTTPException(400, f'climb_types: {t}?')
    if g.get('boulder_grade_system') and g['boulder_grade_system'] not in grades.BOULDER_SYSTEMS:
        raise HTTPException(400, 'boulder_grade_system: HUECO or FONT')
    if g.get('sport_grade_system') and g['sport_grade_system'] not in grades.SYSTEMS:
        raise HTTPException(400, 'sport_grade_system?')
    c = g.get('coords')
    if c is not None and not (set(c) == {'lat', 'lng'} and -90 <= c['lat'] <= 90 and -180 <= c['lng'] <= 180):
        raise HTTPException(400, 'coords: {lat, lng}')
    for k in ('opening_times_text', 'facilities'):
        if g.get(k) is not None and (len(g[k]) > 30 or any(len(x) > 200 for x in g[k])):
            raise HTTPException(400, f'{k}: too long')


def _check_color(c: str | None, what: str):
    if c is not None and not COLOR.match(c):
        raise HTTPException(400, f'{what}: a colour like #E53935')


@router.post('/venues')
def create_gym(body: GymIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    g = {'uuid': str(uuid.uuid4())}
    _set(g, body)
    _check_gym(g)
    with db() as con:
        _put(con, 'gym', g['uuid'], g['uuid'], g, person)
        return _venue(con, g)


@router.patch('/venues/{gym}')
def edit_gym(gym: str, body: GymIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    with db() as con:
        g = _get(con, 'gym', gym)
        if not g:
            raise HTTPException(404, 'no such gym (only gyms built here can be edited here)')
        _set(g, body)
        _check_gym(g)
        _put(con, 'gym', gym, gym, g, person)
        return _venue(con, g)


def _gym_or_404(con, gym: str) -> dict:
    g = _get(con, 'gym', gym)
    if not g:
        raise HTTPException(404, 'no such gym (only gyms built here can be edited here)')
    return g


def _check_zone(z: dict):
    if not z.get('name'):
        raise HTTPException(400, 'a zone needs a name')
    if z.get('climb_type') not in CLIMB_TYPES:
        raise HTTPException(400, 'climb_type: BOULDER or SPORT')
    _check_color(z.get('color'), 'color')


@router.post('/venues/{gym}/zones')
def add_zone(gym: str, body: ZoneIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    with db() as con:
        _gym_or_404(con, gym)
        z = {'uuid': str(uuid.uuid4()), 'name': None, 'color': None, 'climb_type': 'BOULDER'}
        _set(z, body)
        _check_zone(z)
        return _put(con, 'zone', z['uuid'], gym, z, person)


@router.patch('/zones/{zone}')
def edit_zone(zone: str, body: ZoneIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    with db() as con:
        row = con.execute("SELECT gym FROM cg_thing WHERE kind = 'zone' AND id = ?", (zone,)).fetchone()
        if not row:
            raise HTTPException(404, 'no such zone')
        z = _get(con, 'zone', zone)
        _set(z, body)
        _check_zone(z)
        return _put(con, 'zone', zone, row[0], z, person)


def _blank_route(gym: str) -> dict:
    return {
        'uuid': str(uuid.uuid4()), 'name': None, 'description': None, 'colors': '#8B93A7', 'start_time': None,
        'scheduled_end_time': None, 'zone': None, 'circuit': None, 'setters': [], 'status': 'ACTIVE', 'venue': gym,
        'climb_type': 'BOULDER', 'grade_internal': None, 'grade_value': None, 'grade_system': None, 'style': None,
        'styles': [], 'skills': [], 'holds': [], 'successes_count': 0, 'flashes_count': 0, 'attempts_count': 0,
        'climbers_count': 0, 'has_first_ascent': False, 'feedback': None, 'attempts': None, 'tag': None, 'height': None,
        'auto_belay': False, 'map': None, 'map_position': None,
    }


def _apply_route(con, gym: dict, r: dict, patch: RouteIn):
    p = patch.model_dump(exclude_unset=True)
    for k in ('name', 'colors', 'climb_type', 'grade_value', 'grade_system', 'description', 'start_time', 'scheduled_end_time', 'height', 'map', 'map_position', 'status'):
        if k in p:
            r[k] = p[k]
    for k in ('setters', 'styles', 'holds'):
        if k in p:
            r[k] = [str(x)[:60] for x in (p[k] or [])][:20]
    if 'zone' in p:
        r['zone'] = p['zone'] or None
    if 'circuit' in p or 'circuit_color' in p:
        name = p.get('circuit', (r.get('circuit') or {}).get('name'))
        color = p.get('circuit_color', ((r.get('circuit') or {}).get('colors') or [None])[0])
        _check_color(color, 'circuit_color')
        r['circuit'] = {'uuid': f"{gym['uuid']}:{name}", 'name': name, 'colors': [color] if color else []} if name else None
    if 'tag' in p:
        r['tag'] = {'id': str(p['tag']), 'number': p['tag'], 'color': None} if p['tag'] is not None else None
    if r['climb_type'] not in CLIMB_TYPES:
        raise HTTPException(400, 'climb_type: BOULDER or SPORT')
    if r['status'] not in ('ACTIVE', 'STRIPPED'):
        raise HTTPException(400, 'status: ACTIVE or STRIPPED')
    _check_color(r['colors'], 'colors')
    if r['map']:
        mr = con.execute("SELECT gym FROM cg_thing WHERE kind = 'map' AND id = ?", (r['map'],)).fetchone()
        if not mr or mr[0] != gym['uuid']:
            raise HTTPException(400, 'map: not at this gym')
    if not r['grade_system']:
        r['grade_system'] = (gym.get('boulder_grade_system') or 'HUECO') if r['climb_type'] == 'BOULDER' else (gym.get('sport_grade_system') or 'FRENCH')
    r['grade_internal'] = grades.internal(r['grade_system'], r['grade_value'])
    if r['grade_value'] is not None and r['grade_internal'] is None:
        raise HTTPException(400, f"grade_value: not a {r['grade_system']} grade")
    if r.get('zone'):
        zr = con.execute("SELECT gym FROM cg_thing WHERE kind = 'zone' AND id = ?", (r['zone'],)).fetchone()
        if not zr or zr[0] != gym['uuid']:
            raise HTTPException(400, 'zone: not at this gym')


def _room(con, gym: str, more: int):
    up = con.execute("SELECT COUNT(*) FROM cg_thing WHERE gym = ? AND kind = 'route' AND json_extract(body, '$.status') = 'ACTIVE'", (gym,)).fetchone()[0]
    if up + more > MAX_ROUTES:
        raise HTTPException(400, f'a gym has at most {MAX_ROUTES} routes up; take some down first')


@router.post('/venues/{gym}/routes')
async def add_routes(gym: str, request: Request, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    try:
        raw = await request.json()
        bulk = isinstance(raw, dict) and 'routes' in raw
        many = Routes.model_validate(raw).routes if bulk else [RouteIn.model_validate(raw)]
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, str(e)[:500])
    with db() as con:
        g = _gym_or_404(con, gym)
        _room(con, gym, len(many))
        out = []
        for patch in many:
            r = _blank_route(gym)
            _apply_route(con, g, r, patch)
            out.append(_put(con, 'route', r['uuid'], gym, r, person))
        return out if bulk else out[0]


@router.patch('/routes/{route}')
def edit_route(route: str, body: RouteIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    with db() as con:
        r = _get(con, 'route', route)
        if not r:
            raise HTTPException(404, 'no such route')
        g = _gym_or_404(con, r['venue'])
        if body.status == 'ACTIVE' and r['status'] != 'ACTIVE':
            _room(con, r['venue'], 1)
        _apply_route(con, g, r, body)
        return _put(con, 'route', route, r['venue'], r, person)


_SVG_BAD = re.compile(r'<\s*(script|foreignObject|iframe|object|embed|image|use|a)\b|\bon\w+\s*=|javascript:|data:|href\s*=|<!ENTITY|@import|url\(', re.I)


def _svg_size(svg: str) -> tuple[float, float]:
    if not re.match(r'^\s*(<\?xml[^>]*\?>\s*)?<svg\b', svg) or _SVG_BAD.search(svg):
        raise HTTPException(400, 'a floor plan is a plain SVG drawing: no scripts, links, images or outside files')
    vb = re.search(r'viewBox\s*=\s*"\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"', svg)
    if not vb:
        raise HTTPException(400, 'the SVG needs a viewBox')
    return float(vb.group(1)), float(vb.group(2))


@router.put('/venues/{gym}/maps/{map_id}')
def put_map(gym: str, map_id: str, body: MapIn, x_login: str = Header(default='')):
    person, _ = _who(x_login)
    if not re.match(r'^[0-9a-fA-F-]{8,64}$', map_id):
        raise HTTPException(400, 'bad id')
    w, h = _svg_size(body.svg)
    with db() as con:
        _gym_or_404(con, gym)
        old = con.execute("SELECT gym FROM cg_thing WHERE kind = 'map' AND id = ?", (map_id,)).fetchone()
        if old and old[0] != gym:
            raise HTTPException(409, 'that floor plan is another gym’s')
        m = {'uuid': map_id, 'name': body.name, 'svg': body.svg, 'width': w, 'height': h, 'removed': body.removed}
        _put(con, 'map', map_id, gym, m, person)
        return {k: v for k, v in m.items() if k != 'svg'}


def _edit_out(row, me: str) -> dict:
    seq, at, person, by_gym, kind, id, before, after, undoes = row
    b, a = json.loads(before) if before else None, json.loads(after)
    if kind == 'map':  # the drawing itself is big; say whether it changed
        b = b and {**{k: v for k, v in b.items() if k != 'svg'}, 'svg_changed': b.get('svg') != a.get('svg')}
        a = {k: v for k, v in a.items() if k != 'svg'}
    return {'seq': seq, 'at': at, 'by': 'gym' if by_gym else 'climber', 'mine': person == me, 'kind': kind, 'id': id, 'before': b, 'after': a, 'undoes': undoes}


@router.get('/venues/{gym}/history')
def history(gym: str, before: int | None = None, limit: int = 100, x_login: str = Header(default='')):
    me, _ = _who(x_login)
    with db() as con:
        _gym_or_404(con, gym)
        rows = con.execute(
            'SELECT seq, at, person, by_gym, kind, id, gym, before, after, undoes FROM cg_edit WHERE gym = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
            (gym, before or 2**62, max(1, min(limit, 500))),
        ).fetchall()
        return {'edits': [_edit_out((r[0], r[1], r[2], r[3], r[4], r[5], r[7], r[8], r[9]), me) for r in rows]}


@router.post('/edits/{seq}/undo')
def undo(seq: int, x_login: str = Header(default='')):
    """Put back what change `seq` replaced. A thing that didn't exist before isn't removed: a
    route comes down, a zone or floor plan is hidden, a gym's page goes back to its name."""
    person, _ = _who(x_login)
    with db() as con:
        row = con.execute('SELECT kind, id, gym, before, after FROM cg_edit WHERE seq = ?', (seq,)).fetchone()
        if not row:
            raise HTTPException(404, 'no such change')
        kind, id, gym, before, after = row
        if before:
            back = json.loads(before)
        else:
            back = {**json.loads(after)}
            if kind == 'route':
                back['status'] = 'STRIPPED'
            elif kind in ('zone', 'map'):
                back['removed'] = True
            else:
                back = {'uuid': back['uuid'], 'name': back['name']}
        if kind == 'route' and back['status'] == 'ACTIVE' and (_get(con, 'route', id) or {}).get('status') != 'ACTIVE':
            _room(con, gym, 1)
        _put(con, kind, id, gym, back, person, undoes=seq)
        return {'ok': True}


# ── claims ─────────────────────────────────────────────────────────────────


@router.post('/venues/{gym}/claim')
def claim(gym: str, body: ClaimIn, x_login: str = Header(default='')):
    """A gym's staff saying it's theirs. An admin checks (by its email's domain, say) and verifies."""
    person, email = _who(x_login)
    with db() as con:
        _gym_or_404(con, gym)
        if con.execute('SELECT 1 FROM cg_claim WHERE gym = ? AND person = ?', (gym, person)).fetchone():
            return {'ok': True, 'already': True}
        con.execute('INSERT INTO cg_claim (gym, person, email, note, at) VALUES (?, ?, ?, ?, ?)', (gym, person, email, body.note, time.time()))
        return {'ok': True}


def _admin(login: str):
    import feedback

    feedback._admin(login)


@router.get('/claims')
def claims(x_login: str = Header(default='')):
    _admin(x_login)
    with db() as con:
        rows = con.execute('SELECT c.id, c.gym, c.email, c.note, c.at, c.verified_at, t.body FROM cg_claim c LEFT JOIN cg_thing t ON t.kind = ? AND t.id = c.gym ORDER BY c.id DESC', ('gym',))
        return {'claims': [{'id': i, 'gym': g, 'gym_name': json.loads(b)['name'] if b else None, 'email': e, 'note': n, 'at': a, 'verified_at': v} for i, g, e, n, a, v, b in rows]}


@router.post('/claims/{claim_id}/verify')
def verify(claim_id: int, x_login: str = Header(default='')):
    _admin(x_login)
    who, _ = _who(x_login)
    with db() as con:
        if not con.execute('UPDATE cg_claim SET verified_at = ?, verified_by = ? WHERE id = ?', (time.time(), who, claim_id)).rowcount:
            raise HTTPException(404, 'no such claim')
        return {'ok': True}
