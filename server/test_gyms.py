"""uv run pytest -q test_gyms.py — gyms built by climbers (gyms.py), served as any gym (gym.py)."""
import pytest

from test_me import ME, YOU
from test_me import client  # noqa: F401  (a fixture)

STRANGER = {'Authorization': 'Bearer secret', 'X-Login': 'Bearer stranger'}
SITE_ONLY = {'Authorization': 'Bearer secret'}


@pytest.fixture(autouse=True)
def no_other_service(monkeypatch):
    """As published: no other service behind /gym (an add-on may set one: connectors.py)."""
    import gym

    monkeypatch.setattr(gym, 'UPSTREAM', None)


@pytest.fixture
def gym(client):
    r = client.post('/gym/venues', json={'name': 'The Shed', 'city': 'Leeds', 'country': 'UK'}, headers=ME)
    assert r.status_code == 200, r.text
    return r.json()['uuid']


def test_a_climber_makes_a_gym_and_everyone_sees_it(client, gym):
    vs = client.get('/gym/venues', headers=YOU).json()['data']
    assert [(v['name'], v['community'], v['verified']) for v in vs] == [('The Shed', True, False)]
    d = client.get(f'/gym/venues/{gym}', headers=YOU).json()
    assert d['city'] == 'Leeds' and d['boulder_grade_system'] == 'HUECO' and d['maps'] == []


def test_writing_needs_a_signed_in_invited_climber(client, gym):
    assert client.post('/gym/venues', json={'name': 'X'}, headers=SITE_ONLY).status_code == 401
    assert client.post('/gym/venues', json={'name': 'X'}, headers=STRANGER).status_code == 403
    assert client.post('/gym/venues', json={'name': 'X'}).status_code == 401  # no data token


def test_routes_zones_and_grades(client, gym):
    z = client.post(f'/gym/venues/{gym}/zones', json={'name': 'Cave', 'color': '#334455', 'climb_type': 'BOULDER'}, headers=ME).json()
    r = client.post(f'/gym/venues/{gym}/routes', json={'colors': '#E53935', 'grade_value': 'V4', 'zone': z['uuid'], 'circuit': 'Reds'}, headers=YOU)
    assert r.status_code == 200, r.text
    route = r.json()
    assert route['grade_internal'] == 17.5 and route['grade_system'] == 'HUECO'
    got = client.get(f'/gym/venues/{gym}/routes?climb_type=BOULDER', headers=ME).json()['data']
    assert got[0]['zone'] == {'uuid': z['uuid'], 'name': 'Cave'}
    assert got[0]['circuit']['name'] == 'Reds'
    assert client.get(f'/gym/venues/{gym}/zones', headers=ME).json()['data'][0]['routes_count'] == 1
    # a grade the system doesn't have, a zone from another gym
    assert client.post(f'/gym/venues/{gym}/routes', json={'grade_value': '7A'}, headers=ME).status_code == 400
    other = client.post('/gym/venues', json={'name': 'Elsewhere'}, headers=ME).json()['uuid']
    assert client.post(f'/gym/venues/{other}/routes', json={'zone': z['uuid']}, headers=ME).status_code == 400
    # a Font gym's routes are in Font
    font = client.post('/gym/venues', json={'name': 'Bloc', 'boulder_grade_system': 'FONT'}, headers=ME).json()['uuid']
    assert client.post(f'/gym/venues/{font}/routes', json={'grade_value': '7A'}, headers=ME).json()['grade_internal'] == 21


def test_many_routes_at_once(client, gym):
    r = client.post(f'/gym/venues/{gym}/routes', json={'routes': [{'grade_value': f'V{n}'} for n in range(6)]}, headers=ME)
    assert r.status_code == 200 and len(r.json()) == 6
    assert client.get(f'/gym/venues/{gym}', headers=ME).json()['stats']['routes_count'] == 6
    assert client.post(f'/gym/venues/{gym}/routes', json=[1, 2], headers=ME).status_code == 422


def test_routes_come_down_and_go_back_up_never_deleted(client, gym):
    rid = client.post(f'/gym/venues/{gym}/routes', json={'grade_value': 'V2'}, headers=ME).json()['uuid']
    assert client.patch(f'/gym/routes/{rid}', json={'status': 'STRIPPED'}, headers=YOU).status_code == 200
    rs = client.get(f'/gym/venues/{gym}/routes?climb_type=BOULDER', headers=ME).json()['data']
    assert [x['status'] for x in rs] == ['STRIPPED']
    assert client.get(f'/gym/venues/{gym}', headers=ME).json()['stats']['routes_count'] == 0
    assert client.patch(f'/gym/routes/{rid}', json={'status': 'GONE'}, headers=YOU).status_code == 400
    for path in (f'/gym/venues/{gym}', f'/gym/routes/{rid}'):
        assert client.delete(path, headers=ME).status_code == 405


def test_every_change_is_kept_and_anyone_can_undo_it(client, gym):
    rid = client.post(f'/gym/venues/{gym}/routes', json={'grade_value': 'V3', 'name': 'Good one'}, headers=ME).json()['uuid']
    client.patch(f'/gym/routes/{rid}', json={'name': 'rubbish', 'grade_value': 'V9'}, headers=YOU)
    h = client.get(f'/gym/venues/{gym}/history', headers=ME).json()['edits']
    assert [(e['kind'], e['mine']) for e in h] == [('route', False), ('route', True), ('gym', True)]
    assert h[0]['before']['name'] == 'Good one' and h[0]['after']['name'] == 'rubbish'
    assert client.post(f"/gym/edits/{h[0]['seq']}/undo", headers=ME).status_code == 200
    r = client.get(f'/gym/venues/{gym}/routes?climb_type=BOULDER', headers=ME).json()['data'][0]
    assert (r['name'], r['grade_value']) == ('Good one', 'V3')
    # undoing a route's making takes it down, it doesn't delete it
    first = client.get(f'/gym/venues/{gym}/history', headers=ME).json()['edits'][-2]
    client.post(f"/gym/edits/{first['seq']}/undo", headers=YOU)
    assert client.get(f'/gym/venues/{gym}/routes?climb_type=BOULDER', headers=ME).json()['data'][0]['status'] == 'STRIPPED'
    # undoing the gym's making leaves the gym, by its name
    made = client.get(f'/gym/venues/{gym}/history', headers=ME).json()['edits'][-1]
    client.post(f"/gym/edits/{made['seq']}/undo", headers=YOU)
    assert client.get(f'/gym/venues/{gym}', headers=ME).json()['name'] == 'The Shed'


def test_a_verified_gym_is_marked_and_can_lock_nothing(client, gym, monkeypatch):
    monkeypatch.setenv('ADMINS', 'me@x.com')
    assert client.post(f'/gym/venues/{gym}/claim', json={'note': 'I run it'}, headers=YOU).status_code == 200
    assert client.get('/gym/claims', headers=YOU).status_code == 403
    claim = client.get('/gym/claims', headers=ME).json()['claims'][0]
    assert claim['gym_name'] == 'The Shed' and claim['verified_at'] is None
    assert client.post(f"/gym/claims/{claim['id']}/verify", headers=ME).status_code == 200
    assert client.get(f'/gym/venues/{gym}', headers=ME).json()['verified'] is True
    client.patch(f'/gym/venues/{gym}', json={'description': 'Official'}, headers=YOU)
    client.patch(f'/gym/venues/{gym}', json={'description': 'Better'}, headers=ME)
    h = client.get(f'/gym/venues/{gym}/history', headers=ME).json()['edits']
    assert [e['by'] for e in h[:2]] == ['climber', 'gym']
    # the gym's own change is as undoable as anyone's
    assert client.post(f"/gym/edits/{h[1]['seq']}/undo", headers=ME).status_code == 200


def test_floor_plans_are_drawings_only(client, gym):
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#eee"/></svg>'
    mid = '0b6f9a32-5d2a-4c1e-9c33-6d1f0e0a1b2c'
    r = client.put(f'/gym/venues/{gym}/maps/{mid}', json={'name': 'Ground floor', 'svg': svg}, headers=ME)
    assert r.status_code == 200 and (r.json()['width'], r.json()['height']) == (400, 300)
    got = client.get(f'/gym/maps/{mid}.svg', headers=ME)
    assert got.text == svg and "default-src 'none'" in got.headers['content-security-policy']
    assert client.get(f'/gym/venues/{gym}', headers=ME).json()['maps'][0]['name'] == 'Ground floor'
    for bad in (
        svg.replace('<rect', '<script>alert(1)</script><rect'),
        svg.replace('<rect', '<rect onload="alert(1)"'),
        svg.replace('<rect', '<image href="https://x.example/a.png"/><rect'),
        '<html><svg viewBox="0 0 1 1"/></html>',
        svg.replace(' viewBox="0 0 400 300"', ''),
    ):
        assert client.put(f'/gym/venues/{gym}/maps/{mid}', json={'name': 'x', 'svg': bad}, headers=ME).status_code == 400, bad
    other = client.post('/gym/venues', json={'name': 'Elsewhere'}, headers=ME).json()['uuid']
    assert client.put(f'/gym/venues/{other}/maps/{mid}', json={'name': 'mine now', 'svg': svg}, headers=ME).status_code == 409
    rid = client.post(f'/gym/venues/{other}/routes', json={}, headers=ME).json()['uuid']
    assert client.patch(f'/gym/routes/{rid}', json={'map': mid}, headers=ME).status_code == 400


def test_the_grade_table_is_our_own_without_another_service(client):
    g = client.get('/gym/grades', headers=ME).json()
    assert g['HUECO'][:3] == ['VB', 'V0-', 'V0'] and g['mappings']['FONT']['7A'] == g['mappings']['HUECO']['V6']
    for system, labels in g.items():
        if isinstance(labels, list):
            nums = [g['mappings'][system][x] for x in labels]
            assert nums == sorted(nums), system


def test_only_gyms_built_here_are_edited_here(client):
    assert client.patch('/gym/venues/0b6f9a32-0000-4c1e-9c33-6d1f0e0a1b2c', json={'name': 'Mine'}, headers=ME).status_code == 404
