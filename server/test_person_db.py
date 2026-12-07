"""uv run pytest -q test_person_db.py"""
import sqlite3

import pytest

import person_db


def tables(con):
    return [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]


def test_new_file_is_made_at_the_latest_schema(tmp_path):
    con = person_db.open_person(tmp_path / 'p.db')
    assert person_db.version(con) == person_db.latest() >= 1
    assert {'meta', 'climbs', 'sessions', 'hang_sets', 'bleau_ticks', 'topo_ticks', 'moon_climbs', 'settings'} <= set(tables(con))
    meta = dict(con.execute('SELECT key, value FROM meta'))
    assert meta['schema'] == str(person_db.latest()) and meta['created_at'].isdigit()


def test_every_record_table_follows_the_conventions(tmp_path):
    """id primary key, updated_at, and a deleted flag that defaults to 0: what sync relies on."""
    con = person_db.open_person(tmp_path / 'p.db')
    for t in tables(con):
        if t == 'meta':
            continue
        cols = {r[1]: r for r in con.execute(f'PRAGMA table_info({t})')}  # cid, name, type, notnull, default, pk
        assert cols['id'][2] == 'TEXT' and cols['id'][5] == 1, t
        assert cols['updated_at'][2] == 'INTEGER' and cols['updated_at'][3] == 1, t
        assert cols['deleted'][3] == 1 and cols['deleted'][4] == '0', t


def test_reopening_changes_nothing(tmp_path):
    path = tmp_path / 'p.db'
    con = person_db.open_person(path)
    con.execute("INSERT INTO sessions (id, start_at, updated_at) VALUES ('s1', 1, 1)")
    con.commit()
    created = con.execute("SELECT value FROM meta WHERE key = 'created_at'").fetchone()
    con.close()
    again = person_db.open_person(path)
    assert again.execute("SELECT value FROM meta WHERE key = 'created_at'").fetchone() == created
    assert again.execute('SELECT id FROM sessions').fetchall() == [('s1',)]


def test_a_file_from_newer_code_is_refused(tmp_path):
    path = tmp_path / 'p.db'
    sqlite3.connect(path).execute(f'PRAGMA user_version = {person_db.latest() + 1}')
    with pytest.raises(person_db.TooNew):
        person_db.open_person(path)


def test_a_failed_migration_leaves_the_file_as_it_was(tmp_path, monkeypatch):
    schema = tmp_path / 'schema'
    schema.mkdir()
    (schema / '001_initial.sql').write_text('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);\nCREATE TABLE a (id TEXT PRIMARY KEY);')
    (schema / '002_broken.sql').write_text('CREATE TABLE b (id TEXT PRIMARY KEY);\nINSERT INTO nowhere VALUES (1);')
    monkeypatch.setattr(person_db, 'SCHEMA_DIR', schema)
    path = tmp_path / 'p.db'
    with pytest.raises(sqlite3.OperationalError):
        person_db.open_person(path)
    con = sqlite3.connect(path)
    assert person_db.version(con) == 1, 'the first migration stays applied'
    assert 'b' not in tables(con), 'the broken one left nothing behind'
    # fixed, it runs on the next open
    (schema / '002_broken.sql').write_text('CREATE TABLE b (id TEXT PRIMARY KEY);')
    assert person_db.version(person_db.open_person(path)) == 2


def test_migrations_are_numbered_without_gaps(tmp_path, monkeypatch):
    schema = tmp_path / 'schema'
    schema.mkdir()
    (schema / '001_a.sql').write_text('')
    (schema / '003_c.sql').write_text('')
    monkeypatch.setattr(person_db, 'SCHEMA_DIR', schema)
    with pytest.raises(RuntimeError, match='expected migration 002'):
        person_db.migrations()


def test_greek_and_emoji_survive(tmp_path):
    """Names come from everywhere: the file keeps text as it was given."""
    con = person_db.open_person(tmp_path / 'p.db')
    con.execute("INSERT INTO topo_ticks (id, ymd, path, name, grade, crag, genre, style, style_label, updated_at) VALUES ('t', '2026-07-31', 'p', 'Ἀκρόπολις 🧗', '7A', 'c', 'Boulder', 'flash', 'Flash', 1)")
    assert con.execute("SELECT name FROM topo_ticks").fetchone() == ('Ἀκρόπολις 🧗',)


def test_schema_2_clears_entries_deleted_before(tmp_path, monkeypatch):
    """Before schema 2 a deletion only marked the row; its content stayed."""
    import shutil

    old = tmp_path / 'schema'
    old.mkdir()
    shutil.copy(person_db.SCHEMA_DIR / '001_initial.sql', old)
    monkeypatch.setattr(person_db, 'SCHEMA_DIR', old)
    path = tmp_path / 'p.db'
    con = person_db.open_person(path)
    con.execute("INSERT INTO sessions (id, start_at, notes, updated_at, deleted) VALUES ('gone', 5, 'secret', 1, 1), ('kept', 5, 'fine', 1, 0)")
    con.commit()
    con.close()
    monkeypatch.undo()
    con = person_db.open_person(path)
    assert person_db.version(con) >= 2
    rows = dict(con.execute('SELECT id, notes FROM sessions'))
    assert rows == {'gone': None, 'kept': 'fine'}
    assert con.execute("SELECT start_at FROM sessions WHERE id = 'gone'").fetchone() == (0,)


def test_schema_3_copies_hangboard_sets(tmp_path, monkeypatch):
    import shutil

    old = tmp_path / 'schema'
    old.mkdir()
    for f in ('001_initial.sql', '002_clear_deleted.sql'):
        shutil.copy(person_db.SCHEMA_DIR / f, old)
    monkeypatch.setattr(person_db, 'SCHEMA_DIR', old)
    path = tmp_path / 'p.db'
    con = person_db.open_person(path)
    con.execute("INSERT INTO sessions (id, start_at, venue_name, updated_at) VALUES ('s', 1, 'Home', 1)")
    con.execute("""INSERT INTO hang_sets (id, session_id, ts, workout_id, workout_name, step_id, step_name, board_id, board_name, hold_id, hold_name,
        grip, edge_mm, load_kg, hand, hang_s, rest_s, reps, done, updated_at, rev) VALUES
        ('h1', 's', 5, 'maxhangs', 'Max hangs', 'half', 'Half crimp', 'edges', 'Edge', 'edge-20', '20 mm edge', 'Half crimp', 20, -5, 'both', 10, 0, 1, 1, 9, 3),
        ('h2', 'gone', 6, 'w', 'W', 's', 'S', 'hanging', 'Hanging holds', 'hh1', 'Pinch', 'Pinch', NULL, 0, 'right', 7, 3, 6, 4, 9, 4)""")
    con.commit()
    con.close()
    monkeypatch.undo()
    con = person_db.open_person(path)
    rows = {r[0]: r[1:] for r in con.execute('SELECT id, equipment_id, equipment_type_id, depth_mm, load_kg, updated_at, rev FROM training_sets')}
    assert rows == {'h1': ('edges@home', 'hangboard', 20.0, -5.0, 9, 3), 'h2': ('hanging@other', 'hanging-holds', None, 0.0, 9, 4)}
