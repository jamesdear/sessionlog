"""Who uses the website (sessionlog.io), and when: hourly counts, for the owner to see.

Every gated request on the site passes the allowlist check first (access.py, from
web/Caddyfile), which knows whose login it is. That check counts the request here, by hour,
email and area: which proxy (data, or another the site relays to) and the first word of the
path ("data/me"). Nothing else is kept: no full URLs, no content. Requests from accounts not on
the allowlist are counted too, as allowed = 0 (a login nobody knows has no email to count it
under).
Counts older than KEEP_DAYS are dropped.

  GET /usage   a summary, for admins only: the caller's login (passed on by the site as
               X-Login) must belong to an email in $ADMINS (comma-separated,
               a Fly secret, so no emails in the repo). The app shows it as Site activity.

On the server:  fly ssh console -a <data app> -C "python usage.py"  prints the same.
"""
import os
import re
import sqlite3
import sys
import threading
import time
from contextlib import contextmanager

from fastapi import APIRouter, Header, HTTPException

KEEP_DAYS = 90
HOUR = 3600

router = APIRouter()
_prune_lock = threading.Lock()
_last_prune = 0.0


def _db_path() -> str:
    import app  # the DB path lives in app.py (tests point it at a temp file)

    return app.DB


@contextmanager
def db(path: str | None = None):
    con = sqlite3.connect(path or _db_path(), timeout=10)
    try:
        con.execute(
            'CREATE TABLE IF NOT EXISTS usage ('
            ' hour INTEGER NOT NULL, email TEXT NOT NULL, area TEXT NOT NULL, allowed INTEGER NOT NULL,'
            ' count INTEGER NOT NULL, last_at REAL NOT NULL,'
            ' PRIMARY KEY (hour, email, area, allowed))'
        )
        yield con
        con.commit()
    finally:
        con.close()


def area_of(proxy: str, uri: str) -> str:
    """'data' and '/me/sync?x=1' -> 'data/me'. Only words, so no ids or emails get stored."""
    proxy = proxy if re.fullmatch(r'[a-z]{1,10}', proxy or '') else 'other'
    first = (uri or '').lstrip('/').split('?')[0].split('/')[0]
    return f'{proxy}/{first}' if re.fullmatch(r'[a-z_-]{1,24}', first) else proxy


def record(email: str, area: str, allowed: bool, now: float | None = None):
    """Count one request. Never fails the request it's counting."""
    global _last_prune
    now = now or time.time()
    try:
        with db() as con:
            con.execute(
                'INSERT INTO usage (hour, email, area, allowed, count, last_at) VALUES (?, ?, ?, ?, 1, ?) '
                'ON CONFLICT (hour, email, area, allowed) DO UPDATE SET count = count + 1, last_at = excluded.last_at',
                (int(now // HOUR) * HOUR, email.lower(), area, int(allowed), now),
            )
            with _prune_lock:
                if now - _last_prune > 6 * HOUR:
                    _last_prune = now
                    con.execute('DELETE FROM usage WHERE hour < ?', (now - KEEP_DAYS * 86400,))
    except sqlite3.Error:
        pass


def admins() -> set[str]:
    return {e.strip().lower() for e in os.environ.get('ADMINS', '').split(',') if e.strip()}


def summary(con: sqlite3.Connection, now: float | None = None, days: int = 30) -> dict:
    """Per person: last seen, requests today / 7 days / 30 days; requests per day; refusals."""
    now = now or time.time()
    since = now - days * 86400
    day_start = now - 86400
    week = now - 7 * 86400
    people = [
        {'email': e, 'lastSeen': last, 'day': d, 'week': w, 'month': m}
        for e, last, d, w, m in con.execute(
            'SELECT email, MAX(last_at),'
            ' SUM(CASE WHEN hour >= ? THEN count ELSE 0 END),'
            ' SUM(CASE WHEN hour >= ? THEN count ELSE 0 END), SUM(count)'
            ' FROM usage WHERE allowed = 1 AND hour >= ? GROUP BY email ORDER BY MAX(last_at) DESC',
            (day_start - HOUR, week, since),
        )
    ]
    daily = [
        {'day': d, 'requests': n, 'people': p}
        for d, n, p in con.execute(
            "SELECT date(hour, 'unixepoch'), SUM(count), COUNT(DISTINCT email) FROM usage"
            ' WHERE allowed = 1 AND hour >= ? GROUP BY 1 ORDER BY 1',
            (since,),
        )
    ]
    areas = [
        {'area': a, 'requests': n}
        for a, n in con.execute(
            'SELECT area, SUM(count) FROM usage WHERE allowed = 1 AND hour >= ? GROUP BY area ORDER BY 2 DESC LIMIT 15', (week,)
        )
    ]
    refused = [
        {'email': e, 'lastAt': last, 'count': n}
        for e, last, n in con.execute(
            'SELECT email, MAX(last_at), SUM(count) FROM usage WHERE allowed = 0 AND hour >= ? GROUP BY email ORDER BY 2 DESC LIMIT 20',
            (since,),
        )
    ]
    return {'now': now, 'days': days, 'people': people, 'daily': daily, 'areas': areas, 'refused': refused, 'signins': _signins(con, since)}


def _signins(con: sqlite3.Connection, since: float, limit: int = 50) -> list[dict]:
    """Password sign-ins since `since`, newest first, where the server notes them (an add-on's
    table `signins`); none otherwise."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE name = 'signins'").fetchone():
        return []
    return [
        {'at': at, 'username': u, 'ok': bool(ok), 'reason': r}
        for at, u, ok, r in con.execute('SELECT at, username, ok, reason FROM signins WHERE at >= ? ORDER BY at DESC LIMIT ?', (since, limit))
    ]


@router.get('/usage')
def usage(x_login: str = Header(default='')):
    import access

    if not x_login.startswith('Bearer '):
        raise HTTPException(403, 'admins only')
    import accounts
    import me

    pid, email = accounts.who(x_login)
    if not ({email.lower(), *me.emails_of(pid)} & admins()):
        raise HTTPException(403, 'admins only')
    with db() as con:
        return summary(con)


def main() -> int:
    from datetime import datetime

    with db(os.environ.get('GTM_DB', 'routes.db')) as con:
        s = summary(con)
    when = lambda t: datetime.fromtimestamp(t).strftime('%d %b %H:%M')
    print('people (30 days)                      last seen      24h    7d   30d')
    for p in s['people']:
        print(f"  {p['email']:<34}  {when(p['lastSeen'])}  {p['day']:>5} {p['week']:>5} {p['month']:>5}")
    print('\nper day                requests  people')
    for d in s['daily'][-14:]:
        print(f"  {d['day']}          {d['requests']:>6}  {d['people']:>6}")
    print('\nmost used (7 days)')
    for a in s['areas']:
        print(f"  {a['area']:<24} {a['requests']:>6}")
    if s['signins']:
        print('\nsign-ins')
        for x in s['signins'][:20]:
            print(f"  {when(x['at'])}  {'ok    ' if x['ok'] else 'FAILED'}  {x['username']:<34} {x['reason'] or ''}")
    if s['refused']:
        print('\nrefused (not invited / bad login)')
        for r in s['refused']:
            print(f"  {r['email']:<34}  {when(r['lastAt'])}  {r['count']:>5}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
