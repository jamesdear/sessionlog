"""uv run pytest -q"""
import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('GTM_TOKEN', 'secret')
    import app as server
    monkeypatch.setattr(server, 'DB', str(tmp_path / 'routes.db'))
    return TestClient(server.app)


AUTH = {'Authorization': 'Bearer secret'}


def external(monkeypatch, who, seen=None):
    """Another service's logins as a way in (access.EXTERNAL), faked: {login: email}."""
    import access
    from fastapi import HTTPException

    def account_of(login):
        if seen is not None:
            seen.append(login)
        if login not in who:
            raise HTTPException(401, 'not signed in')
        return 'u-' + who[login].lower(), who[login]

    monkeypatch.setattr(access, 'EXTERNAL', ('other', account_of))
    access._accounts.clear()


def invited_and_private(monkeypatch, emails):
    """These emails on the invite list and with the private role (access.py), faked."""
    import access

    emails = {e.lower() for e in emails}
    real = access.with_role
    monkeypatch.setattr(access, 'allowed', lambda e: e.strip().lower() in emails)
    monkeypatch.setattr(access, 'with_role', lambda role: set(emails) if role == 'private' else real(role))


def route(rid, fetched, **kw):
    return {'id': rid, 'fetchedAt': fetched, 'votes': {'styles': {'OVERHANG': 2}}, **kw}


def test_auth_required(client):
    assert client.post('/routes/lookup', json={'ids': ['a']}).status_code == 401
    assert client.post('/routes/lookup', json={'ids': ['a']}, headers={'Authorization': 'Bearer nope'}).status_code == 401
    assert client.get('/health').json() == {'ok': True, 'routes': 0}


def test_roundtrip_and_missing(client):
    assert client.put('/routes', json={'routes': [route('a', 1, style='BARREL'), route('b', 1)]}, headers=AUTH).json() == {'stored': 2}
    r = client.post('/routes/lookup', json={'ids': ['a', 'c', 'a']}, headers=AUTH).json()
    assert [x['id'] for x in r['routes']] == ['a'] and r['missing'] == ['c']
    assert r['routes'][0]['style'] == 'BARREL' and r['routes'][0]['votes']['styles'] == {'OVERHANG': 2}


def test_newer_fetch_wins(client):
    client.put('/routes', json={'routes': [route('a', 10, status='ACTIVE')]}, headers=AUTH)
    client.put('/routes', json={'routes': [route('a', 5, status='OLD')]}, headers=AUTH)
    assert client.post('/routes/lookup', json={'ids': ['a']}, headers=AUTH).json()['routes'][0]['status'] == 'ACTIVE'
    client.put('/routes', json={'routes': [route('a', 20, status='ENDED')]}, headers=AUTH)
    assert client.post('/routes/lookup', json={'ids': ['a']}, headers=AUTH).json()['routes'][0]['status'] == 'ENDED'


def test_access_allowlist(client, monkeypatch):
    import access
    import httpx

    seen = []
    external(monkeypatch, {'Bearer me': 'Me@Example.com', 'Bearer other': 'other@example.com'}, seen)
    assert client.get('/access').status_code == 401
    assert client.get('/access', headers={'Authorization': 'Bearer bad'}).status_code == 401
    assert client.get('/access', headers={'Authorization': 'Bearer me'}).status_code == 403  # empty list: nobody
    with access.db() as con:
        con.execute('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', ('me@example.com',))
    assert client.get('/access', headers={'Authorization': 'Bearer me'}).status_code == 200  # case-insensitive
    r = client.get('/access', headers={'Authorization': 'Bearer other'})
    assert r.status_code == 403 and r.json()['error'] == 'not_invited'
    assert seen.count('Bearer me') == 1  # remembered


def test_access_cli(tmp_path, monkeypatch, capsys):
    import access

    monkeypatch.setenv('GTM_DB', str(tmp_path / 'x.db'))
    assert access.main(['add', 'a@b.c']) == 0
    assert access.main(['remove', 'a@b.c']) == 0
    assert access.main(['list']) == 0
    assert capsys.readouterr().out == 'a@b.c\n'


# --- usage (usage.py) ---

def test_usage_counts_and_admins_only(client, monkeypatch):
    import access
    import httpx
    import usage

    who = {'Bearer me': 'me@example.com', 'Bearer friend': 'friend@example.com', 'Bearer stranger': 'stranger@example.com'}
    external(monkeypatch, who)
    with access.db() as con:
        con.executemany('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', [('me@example.com',), ('friend@example.com',)])
    monkeypatch.setenv('ADMINS', 'Me@Example.com')

    for _ in range(3):
        client.get('/access', headers={'Authorization': 'Bearer friend', 'X-SessionLog-Area': 'data', 'X-Forwarded-Uri': '/me?x=1'})
    client.get('/access', headers={'Authorization': 'Bearer me', 'X-SessionLog-Area': 'bleau', 'X-Forwarded-Uri': '/canche/11057.html'})
    assert client.get('/access', headers={'Authorization': 'Bearer stranger', 'X-SessionLog-Area': 'gt'}).status_code == 403

    # admins only: the data token alone, or a friend's login, isn't enough
    assert client.get('/usage', headers=AUTH).status_code == 403
    assert client.get('/usage', headers={**AUTH, 'X-Login': 'Bearer friend'}).status_code == 403
    assert client.get('/usage', headers={'X-Login': 'Bearer me'}).status_code == 401  # and the data token too
    s = client.get('/usage', headers={**AUTH, 'X-Login': 'Bearer me'}).json()
    people = {p['email']: p for p in s['people']}
    assert people['friend@example.com']['day'] == 3 and people['me@example.com']['week'] == 1
    assert {a['area'] for a in s['areas']} == {'data/me', 'bleau/canche'}
    assert s['refused'][0]['email'] == 'stranger@example.com'
    assert sum(d['requests'] for d in s['daily']) == 4 and s['daily'][0]['people'] == 2


def test_usage_area_of():
    import usage

    assert usage.area_of('data', '/me/sync') == 'data/me'
    assert usage.area_of('topo', '/climbers/someone') == 'topo/climbers'
    assert usage.area_of('data', '/gym/venues/abc') == 'data/gym'
    assert usage.area_of('bleau', '/91.1/176546.html') == 'bleau'
    assert usage.area_of('', '/x') == 'other/x'
    assert usage.area_of('Evil Header', '') == 'other'


# --- the website's Google access (google_auth.py) ---

def test_google_grant_kept_per_person_and_renewed(client, monkeypatch):
    import httpx
    from cryptography.fernet import Fernet
    import access
    import google_auth

    monkeypatch.setenv('GOOGLE_WEB_CLIENT_ID', 'cid')
    monkeypatch.setenv('GOOGLE_WEB_CLIENT_SECRET', 'csecret')
    monkeypatch.setenv('GOOGLE_TOKEN_KEY', Fernet.generate_key().decode())
    external(monkeypatch, {'Bearer me': 'Me@x.com', 'Bearer you': 'you@x.com'})
    monkeypatch.setattr(access, 'allowed', lambda email: True)
    google_auth._live.clear()
    calls = []

    def post(url, data, timeout):
        calls.append((url, dict(data)))
        if url == google_auth.REVOKE_URL:
            return httpx.Response(200)
        if data['grant_type'] == 'authorization_code':
            return httpx.Response(200, json={'access_token': 'a1', 'expires_in': 3599, 'refresh_token': 'R', 'scope': f'openid {google_auth.DRIVE_FILE}'})
        assert data['refresh_token'] == 'R' and data['client_secret'] == 'csecret'
        return httpx.Response(200, json={'access_token': 'a2', 'expires_in': 3599})

    monkeypatch.setattr(google_auth.httpx, 'post', post)
    monkeypatch.setattr(google_auth.httpx, 'get', lambda url, headers, timeout: httpx.Response(200, json={'email': 'me@gmail.com'}))
    me = {'Authorization': 'Bearer secret', 'X-Login': 'Bearer me'}
    you = {'Authorization': 'Bearer secret', 'X-Login': 'Bearer you'}

    assert client.post('/google/connect', json={'code': 'c'}, headers={'X-Login': 'Bearer me'}).status_code == 401  # data token needed
    r = client.post('/google/connect', json={'code': 'c'}, headers=me)
    assert r.status_code == 200 and r.json()['access_token'] == 'a1' and r.json()['email'] == 'me@gmail.com'
    assert calls[0][1]['redirect_uri'] == 'postmessage'
    with google_auth.db() as con:
        stored = con.execute('SELECT refresh FROM google_grants').fetchone()[0]
    assert 'R' != stored  # encrypted at rest

    assert client.post('/google/token', headers=me).json()['access_token'] == 'a1'  # still fresh: no call
    google_auth._live.clear()
    assert client.post('/google/token', headers=me).json()['access_token'] == 'a2'  # renewed from the refresh token
    assert client.post('/google/token', headers=you).status_code == 404  # someone else's grant is never used

    assert client.post('/google/disconnect', headers=me).status_code == 200
    assert calls[-1][0] != google_auth.REVOKE_URL  # forgotten, not revoked (a link straight after would fail)
    assert client.post('/google/token', headers=me).status_code == 404


def test_the_image_has_every_module_the_server_imports():
    """The Dockerfile copies the server's files by name: a new module left out stops it starting."""
    import ast
    import re
    from pathlib import Path

    here = Path(__file__).parent
    copied = set(re.search(r'^COPY (app\.py .*?) \./$', (here / 'Dockerfile').read_text(), re.M).group(1).split())
    mine = {p.name for p in here.glob('*.py') if not p.name.startswith('test_')}
    todo, seen = ['app.py'], set()
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        for node in ast.walk(ast.parse((here / f).read_text())):
            names = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module] if isinstance(node, ast.ImportFrom) and node.module else []
            todo += [f'{n}.py' for n in names if f'{n}.py' in mine]
    assert seen <= copied, f'not in the image: {sorted(seen - copied)}'


# --- bugs and ideas (feedback.py) ---

def test_feedback_from_invited_people_read_by_admins(client, monkeypatch):
    import access
    import httpx

    who = {'Bearer me': 'me@example.com', 'Bearer friend': 'friend@example.com', 'Bearer stranger': 'stranger@example.com'}
    external(monkeypatch, who)
    with access.db() as con:
        con.executemany('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', [('me@example.com',), ('friend@example.com',)])
    monkeypatch.setenv('ADMINS', 'me@example.com')
    friend = {**AUTH, 'X-Login': 'Bearer friend'}
    me = {**AUTH, 'X-Login': 'Bearer me'}
    png = 'data:image/png;base64,iVBORw0KGgo='

    report = {'kind': 'bug', 'text': 'the timer froze', 'screen': 'TrainingTimer', 'params': {'sessionId': 's1'}, 'device': {'platform': 'web'}, 'shot': png}
    assert client.post('/feedback', json=report, headers={**AUTH, 'X-Login': 'Bearer stranger'}).status_code == 403
    assert client.post('/feedback', json=report, headers={'X-Login': 'Bearer friend'}).status_code == 401  # the data token too
    assert client.post('/feedback', json={**report, 'kind': 'rant'}, headers=friend).status_code == 422
    assert client.post('/feedback', json={**report, 'shot': 'data:text/html;base64,PGI+'}, headers=friend).status_code == 400
    rid = client.post('/feedback', json=report, headers=friend).json()['id']
    client.post('/feedback', json={'kind': 'idea', 'text': 'dark mode', 'screen': 'Home'}, headers=friend)

    assert client.get('/feedback', headers=friend).status_code == 403
    rs = client.get('/feedback', headers=me).json()['reports']
    assert [r['kind'] for r in rs] == ['idea', 'bug']
    assert rs[1]['email'] == 'friend@example.com' and rs[1]['params'] == {'sessionId': 's1'} and rs[1]['shot'] and not rs[0]['shot']
    assert client.get(f'/feedback/{rid}/shot', headers=friend).status_code == 403
    pic = client.get(f'/feedback/{rid}/shot', headers=me)
    assert pic.headers['content-type'] == 'image/png' and pic.content.startswith(b'\x89PNG')
    client.post(f'/feedback/{rid}/done', json={'done': True}, headers=me)
    assert client.get('/feedback', headers=me).json()['reports'][1]['done']

    # crashes report themselves, a few an hour at most
    import feedback

    monkeypatch.setattr(feedback, 'CRASHES', 2)
    crash = {'kind': 'crash', 'text': "ReferenceError: Cannot access 'mt' before initialization", 'screen': 'SessionClimb', 'params': {'where': 'screen'}}
    assert [client.post('/feedback', json=crash, headers=friend).status_code for _ in range(3)] == [200, 200, 429]
    assert client.get('/feedback', headers=me).json()['reports'][0]['kind'] == 'crash'


# --- API keys (api_keys.py) ---

def test_api_keys(client, monkeypatch):
    import access
    import httpx

    who = {'Bearer me': 'me@example.com', 'Bearer friend': 'friend@example.com'}
    external(monkeypatch, who)
    with access.db() as con:
        con.executemany('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', [('me@example.com',), ('friend@example.com',)])
    monkeypatch.setenv('ADMINS', 'me@example.com')
    site = {'X-Gtm-Token': 'secret'}

    # made with a sign-in, through the site only
    assert client.post('/session/keys', json={'name': 'cli', 'scope': 'read'}, headers={'Authorization': 'Bearer me'}).status_code == 401
    made = client.post('/session/keys', json={'name': 'cli', 'scope': 'read'}, headers={**site, 'Authorization': 'Bearer me'}).json()
    read = made['key']
    assert read.startswith('slk_') and made['hint'] == read[:8] and made['scope'] == 'read'
    full = client.post('/session/keys', json={'name': 'sync', 'scope': 'full'}, headers={**site, 'Authorization': 'Bearer me'}).json()['key']
    assert client.post('/session/keys', json={'name': 'x', 'scope': 'admin'}, headers={**site, 'Authorization': 'Bearer me'}).status_code == 422
    # a key can't manage keys
    assert client.get('/session/keys', headers={**site, 'Authorization': f'Bearer {read}'}).status_code == 403
    keys = client.get('/session/keys', headers={**site, 'Authorization': 'Bearer me'}).json()['keys']
    assert {k['name'] for k in keys} == {'cli', 'sync'} and all('key' not in k for k in keys)
    assert client.get('/session/keys', headers={**site, 'Authorization': 'Bearer friend'}).json()['keys'] == []

    # the site's gate: data only; GETs only for a read key
    gate = lambda key, method='GET', area='data': client.get('/access', headers={'Authorization': f'Bearer {key}', 'X-SessionLog-Area': area, 'X-Forwarded-Method': method}).status_code
    assert gate(read) == 200 and gate(read, 'POST') == 403 and gate(full, 'POST') == 200
    assert gate(read, area='gt') == 403 and gate('slk_nope') == 401

    # on the data server, as the site passes it on: reads as me
    as_key = lambda key: {**AUTH, 'X-Login': f'Bearer {key}'}
    assert client.get('/feedback', headers=as_key(read)).status_code == 200
    assert client.post('/feedback', json={'kind': 'idea', 'text': 'x', 'screen': 'Home'}, headers=as_key(read)).status_code == 403
    assert client.post('/feedback', json={'kind': 'idea', 'text': 'x', 'screen': 'Home'}, headers=as_key(full)).status_code == 200
    assert client.get('/me/database', headers=as_key(read)).status_code == 200
    assert next(k for k in client.get('/session/keys', headers={**site, 'Authorization': 'Bearer me'}).json()['keys'] if k['name'] == 'cli')['usedAt']

    # revoked: gone at once; only by its owner
    kid = next(k['id'] for k in keys if k['name'] == 'cli')
    assert client.delete(f'/session/keys/{kid}', headers={**site, 'Authorization': 'Bearer friend'}).status_code == 404
    assert client.delete(f'/session/keys/{kid}', headers={**site, 'Authorization': 'Bearer me'}).status_code == 200
    assert client.get('/feedback', headers=as_key(read)).status_code == 401

    # uninvited again: the key stops working
    with access.db() as con:
        con.execute("DELETE FROM allowlist WHERE email = 'me@example.com'")
    assert client.get('/feedback', headers=as_key(full)).status_code == 403


# --- roles and People (access.py, people.py) ---

def test_private_role_is_not_the_invite(client, monkeypatch):
    import access

    external(monkeypatch, {'Bearer inv': 'inv@example.com', 'Bearer priv': 'priv@example.com', 'Bearer boss': 'boss@example.com'})
    monkeypatch.setenv('ADMINS', 'Boss@Example.com')
    with access.db() as con:
        con.executemany('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', [('inv@example.com',), ('priv@example.com',), ('boss@example.com',)])
        con.execute("INSERT INTO roles (email, role, added_at) VALUES ('PRIV@example.com', 'private', 0)")
    gt = lambda who: client.get('/access', headers={'Authorization': who, 'X-SessionLog-Area': 'gt'}).status_code
    assert gt('Bearer inv') == 403 and gt('Bearer priv') == 200 and gt('Bearer boss') == 200  # admins have it too
    assert client.get('/access', headers={'Authorization': 'Bearer inv', 'X-SessionLog-Area': 'data'}).status_code == 200
    assert not access.is_admin(None, 'priv@example.com') and access.is_admin(None, 'boss@example.com')


def test_people_admins_only(client, monkeypatch):
    import access
    import api_keys

    external(monkeypatch, {'Bearer boss': 'boss@example.com', 'Bearer friend': 'friend@example.com'})
    monkeypatch.setenv('ADMINS', 'boss@example.com')
    with access.db() as con:
        con.executemany('INSERT INTO allowlist (email, added_at) VALUES (?, 0)', [('boss@example.com',), ('friend@example.com',)])
    boss = {**AUTH, 'X-Login': 'Bearer boss'}
    friend = {**AUTH, 'X-Login': 'Bearer friend'}

    # not for anyone else, nor without the data token
    assert client.get('/people', headers=friend).status_code == 403
    assert client.post('/people', json={'email': 'x@y.com'}, headers=friend).status_code == 403
    assert client.get('/people', headers={'X-Login': 'Bearer boss'}).status_code == 401
    assert client.get('/usage', headers=friend).status_code == 403

    p = client.get('/people', headers=boss).json()
    assert {x['email']: (x['admin'], x['fixed']) for x in p['people']} == {'boss@example.com': (True, True), 'friend@example.com': (False, False)}

    # inviting, giving the private role
    r = client.post('/people', json={'email': ' New@Example.com ', 'private': True}, headers=boss).json()
    new = next(x for x in r['people'] if x['email'] == 'new@example.com')
    assert new['invited'] and new['private'] and not new['admin']
    assert access.allowed('new@example.com') and access.listed(None, 'NEW@example.com')
    assert client.post('/people', json={'email': 'nope'}, headers=boss).status_code == 422

    # a new admin can do it too; taking it away again stops them
    client.post('/people', json={'email': 'friend@example.com', 'admin': True}, headers=boss)
    assert client.get('/people', headers=friend).status_code == 200
    client.post('/people', json={'email': 'friend@example.com', 'admin': False}, headers=boss)
    assert client.get('/people', headers=friend).status_code == 403

    # removing: everything goes, but not an admin by $ADMINS
    client.delete('/people/new@example.com', headers=boss)
    assert not access.allowed('new@example.com') and not access.listed(None, 'new@example.com')
    assert client.delete('/people/boss@example.com', headers=boss).status_code == 409

    # an admin's API key works too: a read-only one only reads
    import api_keys

    tok = client.post('/session/keys', json={'name': 'r', 'scope': 'read'}, headers={'X-Gtm-Token': 'secret', 'Authorization': 'Bearer boss'})
    assert tok.status_code == 200, tok.text
    ro = {**AUTH, 'X-Login': f"Bearer {tok.json()['key']}"}
    assert client.get('/people', headers=ro).status_code == 200
    assert client.post('/people', json={'email': 'x@y.com'}, headers=ro).status_code == 403
    full = client.post('/session/keys', json={'name': 'f', 'scope': 'full'}, headers={'X-Gtm-Token': 'secret', 'Authorization': 'Bearer boss'}).json()['key']
    assert client.post('/people', json={'email': 'x@y.com', 'private': True}, headers={**AUTH, 'X-Login': f'Bearer {full}'}).status_code == 200
