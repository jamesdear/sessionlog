"""uv run pytest -q test_me.py — each person's own database (me.py)."""
import sqlite3

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('GTM_TOKEN', 'secret')
    monkeypatch.setenv('GTM_PEOPLE', str(tmp_path / 'people'))
    import access
    import app as server
    import me

    monkeypatch.setattr(server, 'DB', str(tmp_path / 'routes.db'))
    accounts = {'Bearer me': ('u-me', 'Me@x.com'), 'Bearer you': ('u-you', 'you@x.com'), 'Bearer stranger': ('u-s', 's@x.com')}
    monkeypatch.setattr(access, 'EXTERNAL', ('other', lambda login: accounts[login]))
    monkeypatch.setattr(access, 'REMEMBER', 0)  # tests change who's who
    access._accounts.clear()
    server.accounts = accounts  # tests change who's who
    monkeypatch.setattr(access, 'allowed', lambda email: email != 's@x.com')
    me._cols_cache.clear()
    me._types_cache.clear()
    me._blank_cache.clear()
    return TestClient(server.app)


ME = {'Authorization': 'Bearer secret', 'X-Login': 'Bearer me'}
YOU = {'Authorization': 'Bearer secret', 'X-Login': 'Bearer you'}


def session(sid, at, **kw):
    return {'id': sid, 'start_at': 1_000, 'end_at': None, 'venue_id': None, 'venue_name': None, 'notes': None, 'updated_at': at, **kw}


def hang(hid, at, **kw):
    return {
        'id': hid, 'session_id': 's1', 'ts': 1_000, 'workout_id': 'maxhangs', 'workout_name': 'Max hangs', 'step_id': 'half',
        'step_name': 'Half crimp', 'board_id': 'bm1000', 'board_name': 'Beastmaker 1000', 'hold_id': 'pocket-4-med',
        'hold_name': 'Medium 4-finger', 'grip': 'Half crimp', 'edge_mm': None, 'load_kg': 10, 'hand': 'both', 'hang_s': 10,
        'rest_s': 0, 'reps': 1, 'done': 1, 'failed_at_s': None, 'notes': None, 'updated_at': at, **kw,
    }


def sync(client, who, since=0, **changes):
    r = client.post('/me/sync', json={'since': since, 'changes': changes}, headers=who)
    assert r.status_code == 200, r.text
    return r.json()


def test_needs_the_data_token_and_a_login(client):
    assert client.post('/me/sync', json={}).status_code == 401
    assert client.post('/me/sync', json={}, headers={'Authorization': 'Bearer secret'}).status_code == 401


def test_rows_go_in_and_come_back_to_another_device(client):
    r = sync(client, ME, sessions=[session('s1', 5, notes='fingers ok')], hang_sets=[hang('h1', 5)])
    assert r['accepted'] == 2 and r['rejected'] == [] and r['rev'] == 3, 'the hangboard set also became a training set'
    # a second device, from scratch: gets everything
    r2 = sync(client, ME)
    assert [s['notes'] for s in r2['rows']['sessions']] == ['fingers ok']
    assert r2['rows']['hang_sets'][0]['hold_name'] == 'Medium 4-finger' and r2['rows']['hang_sets'][0]['deleted'] == 0
    # and from where it was: nothing new
    assert sync(client, ME, since=r2['rev'])['rows'] == {}


def test_newest_wins_and_old_news_is_ignored(client):
    sync(client, ME, sessions=[session('s1', 10, notes='new')])
    r = sync(client, ME, sessions=[session('s1', 5, notes='stale')])
    assert r['accepted'] == 0
    assert sync(client, ME)['rows']['sessions'][0]['notes'] == 'new'
    sync(client, ME, sessions=[session('s1', 11, notes='newer')])
    assert sync(client, ME)['rows']['sessions'][0]['notes'] == 'newer'


def test_deletions_travel(client):
    r = sync(client, ME, sessions=[session('s1', 10)])
    r2 = sync(client, ME, since=r['rev'], sessions=[{'id': 's1', 'updated_at': 12, 'deleted': 1}])
    assert r2['rows']['sessions'] == [{**r2['rows']['sessions'][0], 'id': 's1', 'deleted': 1}]
    # a deletion of something never here does nothing
    assert sync(client, ME, sessions=[{'id': 'ghost', 'updated_at': 1, 'deleted': 1}])['accepted'] == 0


def test_bad_rows_are_turned_away_one_by_one(client):
    r = sync(client, ME, sessions=[session('ok', 1), {'id': 'x', 'updated_at': 1, 'start_at': 1, 'colour': 'red'}, {'id': 'y', 'updated_at': 1}])
    assert r['accepted'] == 1
    assert {x['id'] for x in r['rejected']} == {'x', 'y'}
    assert client.post('/me/sync', json={'changes': {'passwords': []}}, headers=ME).status_code == 400


def test_one_persons_file_is_never_anothers(client):
    sync(client, ME, sessions=[session('s1', 1, notes='mine')])
    assert sync(client, YOU)['rows'] == {}


def test_paging(client, monkeypatch):
    import me

    monkeypatch.setattr(me, 'PAGE', 3)
    sync(client, ME, sessions=[session(f's{i}', 1) for i in range(4)], hang_sets=[hang(f'h{i}', 1) for i in range(3)])
    got, since, more = [], 0, True
    while more:
        r = client.post('/me/sync', json={'since': since, 'tables': ['sessions', 'hang_sets']}, headers=ME).json()
        got += [x['id'] for rows in r['rows'].values() for x in rows]
        since, more = r['rev'], r['more']
    assert sorted(got) == sorted([f's{i}' for i in range(4)] + [f'h{i}' for i in range(3)])


def test_only_the_tables_asked_for(client):
    sync(client, ME, sessions=[session('s1', 1)], hang_sets=[hang('h1', 1)])
    r = client.post('/me/sync', json={'tables': ['hang_sets']}, headers=ME).json()
    assert list(r['rows']) == ['hang_sets']


def test_download_is_the_whole_file(client, tmp_path):
    sync(client, ME, sessions=[session('s1', 1, notes='take me with you')])
    r = client.get('/me/database', headers=ME)
    assert r.status_code == 200 and 'sessionlog-' in r.headers['content-disposition']
    f = tmp_path / 'download.db'
    f.write_bytes(r.content)
    con = sqlite3.connect(f)
    assert con.execute('SELECT notes FROM sessions').fetchone() == ('take me with you',)
    assert con.execute('PRAGMA user_version').fetchone()[0] >= 1
    # nothing left behind but the person's own file
    assert [f.suffix for f in (tmp_path / 'people').iterdir() if f.suffix == '.db'] == ['.db'], 'the copy made for the download is gone'


def climb(cid, at, gt_id=None):
    return {
        'id': cid, 'ts': 1, 'outcome': 'flash', 'tries': 1, 'venue_id': 'v', 'venue_name': 'Gym', 'route_id': 'r', 'route_name': None,
        'route_color': 'red', 'route_zone': None, 'route_circuit': None, 'route_type': 'BOULDER', 'route_grade': '6B', 'route_gi': 40,
        'route_system': None, 'points': None, 'is_repeat': 0, 'sport_type': None, 'rests_count': None, 'segments_count': None,
        'notes': None, 'gt_id': gt_id, 'gt_sig': None, 'gt_posted_at': None, 'updated_at': at,
    }


def test_one_gym_app_climb_under_two_ids_is_kept_once(client):
    """Logged on the phone (its own id), read in from a linked gym app on the web (gt-<id>)."""
    sync(client, ME, climbs=[climb('phone-id', 5, gt_id='u1')])
    r = sync(client, ME, climbs=[climb('gt-u1', 9, gt_id='u1')])
    assert r['rejected'] == [] and r['accepted'] == 0
    assert [c['id'] for c in sync(client, ME)['rows']['climbs']] == ['phone-id']


def test_a_backup_before_the_days_first_write(client, tmp_path, monkeypatch):
    import me

    sync(client, ME, sessions=[session('s1', 1)])  # the file is made: nothing to back up yet
    backups = tmp_path / 'people' / 'backups'
    assert not backups.exists()
    sync(client, ME, sessions=[session('s2', 1)])
    (person,) = list(backups.iterdir())
    days = list(person.iterdir())
    assert len(days) == 1
    assert sqlite3.connect(days[0]).execute('SELECT id FROM sessions').fetchall() == [('s1',)], 'as it was before the write'
    sync(client, ME, sessions=[session('s3', 1)])
    assert len(list(person.iterdir())) == 1, 'one a day'
    sync(client, ME)  # reading never backs up
    # old days go
    for d in ['2026-01-01', '2026-01-02', '2026-01-03']:
        (person / f'{d}.db').write_bytes(b'')
    monkeypatch.setattr(me, 'BACKUP_DAYS', 2)
    days[0].unlink()
    sync(client, ME, sessions=[session('s4', 1)])
    assert sorted(p.name for p in person.iterdir())[0] == '2026-01-03.db' and len(list(person.iterdir())) == 2


def test_only_invited_accounts(client):
    r = client.post('/me/sync', json={}, headers={'Authorization': 'Bearer secret', 'X-Login': 'Bearer stranger'})
    assert r.status_code == 403
    assert client.get('/me/database', headers={'Authorization': 'Bearer secret', 'X-Login': 'Bearer stranger'}).status_code == 403


def test_a_database_file_is_never_taken(client):
    assert client.post('/me/database', content=b'SQLite format 3\x00', headers=ME).status_code == 405


def test_big_requests_are_turned_away_unread(client, monkeypatch):
    import me

    monkeypatch.setattr(me, 'MAX_BODY', 1000)
    r = client.post('/me/sync', json={'changes': {'sessions': [session('s1', 1, notes='x' * 2000)]}}, headers=ME)
    assert r.status_code == 413
    assert sync(client, ME)['rows'] == {}


def test_values_must_be_the_columns_type(client):
    bad = [
        session('a', 1, start_at='yesterday'),  # INTEGER
        session('b', 1, start_at=1.5),
        session('c', 1, start_at=True),
        session('d', 1, notes=12),  # TEXT
        session('e', 1, notes='x' * 10_001),  # too long, even for notes
        session('f', 1, venue_name='x' * 301),  # too long for a name
        {**hang('g', 1), 'load_kg': float('inf')},  # REAL, but not a number
        {**hang('h', 1), 'load_kg': 'heavy'},
        session('i', 1, deleted=2),
        {**session('j', 1), 'id': 'x' * 301},
        {**session('k', 1), 'id': 5},
    ]
    r = client.post('/me/sync', content=__import__('json').dumps({'changes': {'sessions': [b for b in bad if 'session_id' not in b], 'hang_sets': [b for b in bad if 'session_id' in b]}}, allow_nan=True), headers={**ME, 'Content-Type': 'application/json'})
    assert r.status_code == 200, r.text
    assert r.json()['accepted'] == 0 and len(r.json()['rejected']) == len(bad)
    ok = sync(client, ME, sessions=[session('ok', 1, notes='x' * 10_000)], hang_sets=[{**hang('h1', 1), 'load_kg': 7.5}, {**hang('h2', 1), 'load_kg': 5}])
    assert ok['accepted'] == 3, ok['rejected']


def test_changing_your_email_keeps_your_database(client):
    import app as server

    sync(client, ME, sessions=[session('s1', 1, notes='mine')])
    server.accounts['Bearer me'] = ('u-me', 'new@x.com')  # same account, new email (invited too)
    assert [s['notes'] for s in sync(client, ME)['rows']['sessions']] == ['mine']


def test_a_reused_email_gets_its_own_database(client):
    import app as server

    sync(client, ME, sessions=[session('s1', 1, notes='mine')])
    server.accounts['Bearer you'] = ('u-someone-else', 'me@x.com')  # my old address, a new account
    assert sync(client, YOU)['rows'] == {}


def test_a_database_filed_by_email_is_linked_once(client, tmp_path):
    """Databases made before logins (Dec 2026) were filed by email."""
    import app as server
    import me

    con = sqlite3.connect(server.DB)
    con.execute('CREATE TABLE people (email TEXT PRIMARY KEY, file TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)')
    con.execute("INSERT INTO people VALUES ('me@x.com', 'p_old', 1)")
    con.commit()
    import person_db

    old = person_db.open_person(me.people_dir() / 'p_old.db')
    old.execute("INSERT INTO sessions (id, start_at, notes, updated_at, rev) VALUES ('s0', 1, 'from before', 1, 1)")
    old.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('rev', '1')")
    old.commit()
    old.close()
    assert [s['notes'] for s in sync(client, ME)['rows']['sessions']] == ['from before']
    con = sqlite3.connect(server.DB)
    assert con.execute('SELECT * FROM people').fetchall() == [], 'the email row is gone'
    assert con.execute('SELECT provider, subject, person FROM logins').fetchall() == [('other', 'u-me', 'p_old')]
    # the address passes to someone else: they don't get it
    server.accounts['Bearer you'] = ('u-new', 'me@x.com')
    assert sync(client, YOU)['rows'] == {}


def test_a_deletion_leaves_nothing_behind(client, tmp_path):
    sync(client, ME, sessions=[session('s1', 1, notes='private: knee hurts', venue_name='The Arch')])
    sync(client, ME, sessions=[{'id': 's1', 'updated_at': 2, 'deleted': 1}])
    (row,) = sync(client, ME)['rows']['sessions']
    assert row['deleted'] == 1 and row['notes'] is None and row['venue_name'] is None and row['start_at'] == 0
    # nor in the file itself: overwritten, not left in free space
    import me

    con = sqlite3.connect(next(me.people_dir().glob('p_*.db')))
    con.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    con.close()
    raw = b''.join(f.read_bytes() for f in me.people_dir().glob('p_*'))
    assert b'knee hurts' not in raw
    # nor in a download
    assert b'knee hurts' not in client.get('/me/database', headers=ME).content


def test_every_reply_says_which_file_it_is(client):
    a = sync(client, ME, sessions=[session('s1', 1)])
    b = sync(client, ME)
    assert a['db'].startswith('db_') and a['db'] == b['db'] and a['replace'] is False
    assert sync(client, YOU)['db'] != a['db']


def test_restore_puts_a_backup_back_and_tells_devices_to_take_it(client, tmp_path):
    import me

    sync(client, ME, sessions=[session('s1', 1, notes='good')])
    sync(client, ME, sessions=[session('s2', 1, notes='also good')])  # the day's first write after: a backup of s1
    before = sync(client, ME)
    sync(client, ME, sessions=[{'id': 's1', 'updated_at': 9, 'deleted': 1}])  # the mistake
    (pid,) = [p.stem for p in me.people_dir().glob('p_*.db')]
    (day,) = [p.stem for p in (me.people_dir() / 'backups' / pid).glob('20*.db')]
    kept = me.restore(pid, day)
    assert kept.exists(), 'the file as it was is kept'
    after = sync(client, ME)
    assert after['db'] != before['db'] and after['replace'] is True
    assert {s['id']: s['notes'] for s in after['rows']['sessions']} == {'s1': 'good'}, 'as it was that morning'
    # and it carries on as normal
    assert sync(client, ME, sessions=[session('s3', 20)])['accepted'] == 1
    # undoing the restore: put back the file it replaced
    me.restore(pid, kept.name)
    assert 's2' in {s['id'] for s in sync(client, ME)['rows']['sessions']}


def test_restore_refuses_what_it_cant_find(client):
    import me

    with pytest.raises(SystemExit, match='not a person id'):
        me.restore('../../etc', '2026-01-01')
    with pytest.raises(SystemExit, match='no backup'):
        me.restore('p_' + '0' * 24, '2026-01-01')


def test_hangboard_sets_from_older_phones_become_training_sets(client):
    """Schema 3: a phone on the old app still sends hang_sets; the website reads training_sets."""
    sync(client, ME, sessions=[session('s1', 1, venue_id='rw', venue_name='RavensWall')])
    r = sync(client, ME, hang_sets=[hang('h1', 5, load_kg=7.5, hand='left')])
    t = client.post('/me/sync', json={'since': 0, 'tables': ['training_sets']}, headers=ME).json()['rows']['training_sets']
    assert len(t) == 1
    (x,) = t
    assert (x['id'], x['exercise_id'], x['equipment_id'], x['equipment_type_id'], x['load_mode'], x['load_kg'], x['hand'], x['on_s'], x['block_id']) == (
        'h1', 'hang', 'bm1000@rw', 'hangboard', 'body±', 7.5, 'left', 10, 'half')
    revs = [row['rev'] for rows in client.post('/me/sync', json={'since': 0}, headers=ME).json()['rows'].values() for row in rows]
    assert len(revs) == len(set(revs)), 'every change its own number'
    # a correction and a deletion follow it
    sync(client, ME, hang_sets=[hang('h1', 6, load_kg=10)])
    since = r['rev']
    (x,) = client.post('/me/sync', json={'since': since, 'tables': ['training_sets']}, headers=ME).json()['rows']['training_sets']
    assert x['load_kg'] == 10
    sync(client, ME, hang_sets=[{'id': 'h1', 'updated_at': 7, 'deleted': 1}])
    (x,) = client.post('/me/sync', json={'since': 0, 'tables': ['training_sets']}, headers=ME).json()['rows']['training_sets']
    assert x['deleted'] == 1 and x['position_name'] is None


def test_training_sets_go_in_like_anything_else(client):
    row = {
        'id': 't1', 'session_id': 's1', 'ts': 1, 'workout_id': None, 'workout_name': None, 'block_id': None, 'block_name': None,
        'exercise_id': 'pullup', 'exercise_name': 'Pull-up', 'grip': None, 'equipment_id': 'eq1', 'equipment_name': 'Bar',
        'equipment_type_id': 'pullup-bar', 'position_id': None, 'position_name': None, 'depth_mm': None, 'hand': 'both',
        'load_kg': 10, 'load_mode': 'body±', 'bodyweight_kg': 71.5, 'reps': 5, 'on_s': None, 'off_s': None, 'done': 5,
        'failed_at_s': None, 'notes': None, 'updated_at': 1,
    }
    assert sync(client, ME, training_sets=[row])['accepted'] == 1


def test_a_climb_on_a_route_with_a_fractional_grade_number_goes_in(client):
    """A grade_internal isn't always whole (14.2): such climbs were turned away."""
    climb = {
        'id': 'c1', 'ts': 1_000, 'outcome': 'top', 'tries': 2, 'venue_id': 'v', 'venue_name': 'Gym', 'route_id': 'r',
        'route_name': None, 'route_color': '#fff', 'route_zone': None, 'route_circuit': None, 'route_type': 'BOULDER',
        'route_grade': 'V4', 'route_gi': 14.2, 'route_system': 'v', 'points': 12.5, 'is_repeat': 0, 'sport_type': None,
        'rests_count': None, 'segments_count': None, 'notes': None, 'gt_id': None, 'gt_sig': None, 'gt_posted_at': None,
        'updated_at': 1,
    }
    r = sync(client, ME, climbs=[climb])
    assert r['accepted'] == 1 and r['rejected'] == []
    back = sync(client, YOU | {'X-Login': 'Bearer me'})['rows']['climbs'][0]
    assert back['route_gi'] == 14.2 and back['points'] == 12.5
    # still a number
    assert sync(client, ME, climbs=[{**climb, 'id': 'c2', 'route_gi': 'V4'}])['rejected']


def test_the_spreadsheet_has_a_sheet_per_table_without_deleted_rows(client):
    import io

    from openpyxl import load_workbook

    sync(client, ME, sessions=[session('s1', 1, start_at=1_700_000_000_000, notes='=cmd|calc'), {**session('s2', 1), 'deleted': 1}])
    r = client.get('/me/spreadsheet', headers=ME)
    assert r.status_code == 200 and 'sessionlog-' in r.headers['content-disposition']
    wb = load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames[:2] == ['Gym climbs', 'Sessions']
    rows = list(wb['Sessions'].values)
    head = rows[0]
    assert 'rev' not in head and 'deleted' not in head and 'start_at (UTC)' in head
    assert [x[head.index('id')] for x in rows[1:]] == ['s1']  # the deleted one isn't there
    s1 = rows[1]
    assert s1[head.index('start_at (UTC)')].year == 2023  # a real date, not ms
    assert s1[head.index('notes')] == "'=cmd|calc"  # text, never a formula
