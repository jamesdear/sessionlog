"""uv run pytest -q test_accounts.py — SessionLog's own sign-in (accounts.py)."""
import httpx
import pytest
from fastapi.testclient import TestClient


# another service's logins, faked (access.EXTERNAL)
PROVIDER = 'other'


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('GTM_TOKEN', 'secret')
    monkeypatch.setenv('GTM_PEOPLE', str(tmp_path / 'people'))
    monkeypatch.setenv('GOOGLE_WEB_CLIENT_ID', 'cid')
    import access
    import accounts
    import app as server
    import me

    monkeypatch.setattr(server, 'DB', str(tmp_path / 'routes.db'))
    gt = {'Bearer gt-me': ('u-me', 'me@x.com'), 'Bearer gt-other': ('u-other', 'carl.old@x.com'), 'Bearer gt-late': ('u-late', 'late@x.com')}
    monkeypatch.setattr(access, 'EXTERNAL', (PROVIDER, lambda login: gt[login]))
    monkeypatch.setattr(access, 'REMEMBER', 0)
    access._accounts.clear()
    invited = {'me@x.com', 'friend@example.com', 'late@x.com'}
    monkeypatch.setattr(access, 'allowed', lambda email: email.strip().lower() in invited)
    private = set(invited)  # the private role (access.py), for linking Griptonite and the like
    real = access.with_role
    monkeypatch.setattr(access, 'with_role', lambda role: private if role == 'private' else real(role))
    sent: dict[str, str] = {}
    monkeypatch.setattr(accounts, 'send_code', lambda email, code: sent.__setitem__(email, code))
    me._cols_cache.clear()
    me._types_cache.clear()
    me._blank_cache.clear()
    c = TestClient(server.app)
    c.sent = sent
    c.invited = invited
    c.private = private
    return c


SITE = {'X-Gtm-Token': 'secret'}


def data(token):
    return {'Authorization': 'Bearer secret', 'X-Login': f'Bearer {token}'}


def session_row(sid, at=1):
    return {'id': sid, 'start_at': 1_000, 'end_at': None, 'venue_id': None, 'venue_name': None, 'notes': None, 'updated_at': at}


def sync(client, token, changes=None):
    r = client.post('/me/sync', json={'since': 0, 'changes': changes or {}}, headers=data(token))
    assert r.status_code == 200, r.text
    return r.json()


def by_code(client, email):
    assert client.post('/session/email', json={'email': email}, headers=SITE).status_code == 200
    r = client.post('/session/code', json={'email': email, 'code': client.sent[email.strip().lower()]}, headers=SITE)
    assert r.status_code == 200, r.text
    return r.json()


def google_says(monkeypatch, **claims):
    import accounts

    c = {'aud': 'cid', 'iss': 'https://accounts.google.com', 'email_verified': 'true', 'exp': '9999999999', **claims}
    monkeypatch.setattr(accounts.httpx, 'get', lambda url, params, timeout: httpx.Response(200, json=c))


def test_only_the_site_can_ask(client):
    assert client.post('/session/email', json={'email': 'me@x.com'}).status_code == 401
    assert client.post('/session/email', json={'email': 'me@x.com'}, headers={'X-Gtm-Token': 'nope'}).status_code == 401


def test_an_emailed_code_signs_in_and_works_everywhere(client):
    s = by_code(client, 'Friend@Example.com ')
    assert s['token'].startswith('sl_') and s['email'] == 'friend@example.com' and s['linked'] is False
    tok = s['token']
    # the token is the login for the site's proxy and the data server alike
    assert client.get('/access', headers={'Authorization': f'Bearer {tok}'}).status_code == 200
    sync(client, tok, {'sessions': [session_row('s1')]})
    assert [r['id'] for r in sync(client, tok)['rows']['sessions']] == ['s1']
    assert client.get('/session/me', headers={**SITE, 'Authorization': f'Bearer {tok}'}).json()['email'] == 'friend@example.com'
    # signing out ends it
    client.post('/session/out', headers={**SITE, 'Authorization': f'Bearer {tok}'})
    assert client.get('/access', headers={'Authorization': f'Bearer {tok}'}).status_code == 401
    assert client.post('/me/sync', json={'since': 0, 'changes': {}}, headers=data(tok)).status_code == 401


def test_codes_go_only_to_invited_addresses_and_say_the_same(client):
    a = client.post('/session/email', json={'email': 'stranger@x.com'}, headers=SITE)
    b = client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE)
    assert a.status_code == b.status_code == 200 and a.json() == b.json()
    assert 'stranger@x.com' not in client.sent
    assert client.post('/session/email', json={'email': 'not an email'}, headers=SITE).status_code == 400


def test_a_wrong_code_counts_and_runs_out(client):
    client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE)
    right = client.sent['friend@example.com']
    wrong = '000000' if right != '000000' else '111111'
    for _ in range(5):
        assert client.post('/session/code', json={'email': 'friend@example.com', 'code': wrong}, headers=SITE).status_code == 401
    # five wrong: even the right one no longer works
    assert client.post('/session/code', json={'email': 'friend@example.com', 'code': right}, headers=SITE).status_code == 401


def test_codes_are_rate_limited(client):
    import accounts

    assert client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE).status_code == 200
    assert client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE).status_code == 429  # just sent
    accounts.RESEND_AFTER_S = 0
    try:
        for _ in range(accounts.SENDS_PER_HOUR - 1):
            assert client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE).status_code == 200
        assert client.post('/session/email', json={'email': 'friend@example.com'}, headers=SITE).status_code == 429
    finally:
        accounts.RESEND_AFTER_S = 30


def test_google_opens_the_data_of_an_early_external_login_with_that_email(client, monkeypatch):
    import me

    monkeypatch.setattr(me, 'MATCH_EXTERNAL_BEFORE', 10**15)  # logins now count as early
    sync(client, 'gt-me', {'sessions': [session_row('mine')]})
    google_says(monkeypatch, sub='g-1', email='Me@x.com', given_name='Sam')
    r = client.post('/session/google', json={'credential': 'x' * 40}, headers=SITE)
    assert r.status_code == 200, r.text
    assert r.json()['linked'] is True and r.json()['name'] == 'Sam'
    assert [x['id'] for x in sync(client, r.json()['token'][0:])['rows']['sessions']] == ['mine']
    # and an emailed code to the same address: the same data again
    assert [x['id'] for x in sync(client, by_code(client, 'me@x.com')['token'])['rows']['sessions']] == ['mine']


def test_a_late_external_login_is_not_claimed_by_email(client, monkeypatch):
    import me

    monkeypatch.setattr(me, 'MATCH_EXTERNAL_BEFORE', 0)  # every login is "late"
    sync(client, 'gt-late', {'sessions': [session_row('theirs')]})
    s = by_code(client, 'late@x.com')
    assert s['linked'] is False
    assert sync(client, s['token'])['rows'] == {}


def test_google_checks_the_token_was_for_us(client, monkeypatch):
    google_says(monkeypatch, sub='g-2', email='friend@example.com', aud='someone-else')
    assert client.post('/session/google', json={'credential': 'x' * 40}, headers=SITE).status_code == 401
    google_says(monkeypatch, sub='g-2', email='friend@example.com', email_verified='false')
    assert client.post('/session/google', json={'credential': 'x' * 40}, headers=SITE).status_code == 401
    google_says(monkeypatch, sub='g-3', email='stranger@gmail.com')
    assert client.post('/session/google', json={'credential': 'x' * 40}, headers=SITE).status_code == 403


def test_external_logins_work_as_before(client):
    assert client.get('/access', headers={'Authorization': 'Bearer gt-me'}).status_code == 200
    r = client.get('/access', headers={'Authorization': 'Bearer gt-other'})  # not invited, not linked
    assert r.status_code == 403 and r.json()['error'] == 'not_invited'
