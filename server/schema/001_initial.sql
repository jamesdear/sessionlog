-- SessionLog: one person's database, schema 1.
--
-- One SQLite file holds everything that's one person's: their climbs, sessions, training
-- and outdoor logs, and their setup. It is theirs to download, keep, query and run
-- SessionLog against themselves (DATA.md). Nothing here is a credential: tokens and grants
-- live in the server's own database, never in this file.
--
-- Conventions, every table:
--   id          TEXT PRIMARY KEY, stable forever (the id the app made, or the source's own)
--   updated_at  INTEGER, ms since 1970-01-01 UTC: when the row last changed (the newest wins
--               when two devices change the same row)
--   deleted     INTEGER 0/1: 1 = deleted, kept so the deletion reaches every device
--   rev         INTEGER: the server's change number when the row last changed there (meta
--               'rev' is the latest); a device asks for rows with rev above the last it saw.
--               0 for rows written outside the server
--   times       INTEGER ms since 1970-01-01 UTC, named *_at or ts; calendar days as TEXT
--               'YYYY-MM-DD' (ymd), as the source gives them
--   booleans    INTEGER 0/1
--   names       copied onto rows where it matters (a climb keeps its route's name and grade)
--               so the file reads on its own, without the gym's data or the app
--
-- Migrations: numbered files (001_*.sql, 002_*.sql…) run in order when a file is opened by
-- newer code; PRAGMA user_version is the last one applied.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,  -- created_at, schema, migrated_by, rev
  value TEXT NOT NULL
);

-- Gym climbs: one row per log entry (an attempt, top or flash, with its tries). Where a gym app
-- is linked, climbs logged in either are copied to the other. Every climb is kept here,
-- whichever side it started on: it's the climber's data.
CREATE TABLE climbs (
  id              TEXT PRIMARY KEY,
  ts              INTEGER NOT NULL,  -- when it was climbed
  outcome         TEXT NOT NULL,     -- flash | top | attempt
  tries           INTEGER NOT NULL,  -- attempts in this entry, the send included
  venue_id        TEXT NOT NULL,     -- the gym's id
  venue_name      TEXT NOT NULL,
  route_id        TEXT NOT NULL,     -- the route's id
  route_name      TEXT,              -- many routes have none
  route_color     TEXT NOT NULL,     -- hold colour(s), e.g. '#1A7342' or '#181717:#EFDC37'
  route_zone      TEXT,              -- the wall or area
  route_circuit   TEXT,
  route_type      TEXT NOT NULL,     -- BOULDER | SPORT
  route_grade     TEXT NOT NULL,     -- the grade as the gym labels it
  route_gi        INTEGER NOT NULL,  -- the grade as a number (sorts across systems)
  route_system    TEXT,              -- the grading system's id
  points          INTEGER,           -- a linked gym app's points for it, once known
  is_repeat       INTEGER NOT NULL DEFAULT 0,  -- a send of a route already sent
  sport_type      TEXT,              -- sport only: lead, top rope…
  rests_count     INTEGER,           -- sport only
  segments_count  INTEGER,           -- sport only
  notes           TEXT,
  -- a linked gym app's id and sync state (so no device ever sends a climb twice):
  gt_id           TEXT,              -- the climb's id there, once it exists there
  gt_sig          TEXT,              -- what was last sent there / read from there
  gt_posted_at    INTEGER,           -- sent, its id there not yet known
  updated_at      INTEGER NOT NULL,
  deleted         INTEGER NOT NULL DEFAULT 0,
  rev             INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX climbs_rev ON climbs (rev);
CREATE INDEX climbs_ts ON climbs (ts);
CREATE UNIQUE INDEX climbs_gt_id ON climbs (gt_id) WHERE gt_id IS NOT NULL AND deleted = 0;

-- Sessions started, ended or noted by hand. Sessions are otherwise worked out from when
-- things were done (a gap of a few hours ends one), so a row exists only when something was
-- set by hand or something (notes, training) belongs to it.
CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  start_at    INTEGER NOT NULL,
  end_at      INTEGER,           -- null: it ends itself after a gap
  venue_id    TEXT,              -- null: away from a gym (home, outdoors, elsewhere)
  venue_name  TEXT,
  notes       TEXT,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sessions_rev ON sessions (rev);
CREATE INDEX sessions_start ON sessions (start_at);

-- Hangboard sets: one row per set, per hand when one-handed. Raw facts only (which board,
-- which hold, what load), so comparisons and conversions can be worked out later.
CREATE TABLE hang_sets (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,     -- sessions.id
  ts            INTEGER NOT NULL,  -- when the set's first hang started
  workout_id    TEXT NOT NULL,
  workout_name  TEXT NOT NULL,
  step_id       TEXT NOT NULL,     -- the exercise within the workout
  step_name     TEXT NOT NULL,
  board_id      TEXT NOT NULL,     -- e.g. bm1000, edges, hanging
  board_name    TEXT NOT NULL,
  hold_id       TEXT NOT NULL,
  hold_name     TEXT NOT NULL,
  grip          TEXT NOT NULL,     -- as shown, e.g. 'Half crimp'
  edge_mm       REAL,              -- the hold's depth, when known
  load_kg       REAL NOT NULL,     -- added (+) or taken off with a pulley (−); 0 = bodyweight
  hand          TEXT NOT NULL,     -- both | left | right
  hang_s        INTEGER NOT NULL,  -- planned seconds on
  rest_s        INTEGER NOT NULL,  -- planned seconds off between hangs
  reps          INTEGER NOT NULL,  -- hangs in the set
  done          INTEGER NOT NULL,  -- hangs held for their full time
  failed_at_s   REAL,              -- seconds into the hang that was let go of, if one was
  notes         TEXT,
  updated_at    INTEGER NOT NULL,
  deleted       INTEGER NOT NULL DEFAULT 0,
  rev           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX hang_sets_rev ON hang_sets (rev);
CREATE INDEX hang_sets_session ON hang_sets (session_id);
CREATE INDEX hang_sets_ts ON hang_sets (ts);

-- Fontainebleau ticks, copied from bleau.info (one per problem: bleau.info keeps one tick).
CREATE TABLE bleau_ticks (
  id          TEXT PRIMARY KEY,  -- the problem's bleau.info path, e.g. 'canche/11057'
  ymd         TEXT NOT NULL,
  name        TEXT NOT NULL,
  grade       TEXT NOT NULL,     -- bleau.info's grade (Font)
  my_grade    TEXT,              -- mine, when I gave one
  area_id     TEXT NOT NULL,
  area_name   TEXT NOT NULL,
  style       TEXT,              -- first attempt | second attempt | first day | after days | don't know
  rating      INTEGER,           -- my stars, 1–5
  remark      TEXT,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX bleau_ticks_rev ON bleau_ticks (rev);

-- Other outdoor ticks, copied from The Topo (a route ticked twice is two rows).
CREATE TABLE topo_ticks (
  id           TEXT PRIMARY KEY,  -- route path and date, e.g. 'powerlines-16423/foreign-invasion@2026-07-31'
  ymd          TEXT NOT NULL,
  path         TEXT NOT NULL,     -- the route's page on The Topo
  name         TEXT NOT NULL,
  grade        TEXT NOT NULL,
  my_grade     TEXT,
  crag         TEXT NOT NULL,
  genre        TEXT NOT NULL,     -- Boulder, Sport, Trad…
  style        TEXT NOT NULL,     -- onsight | flash | redpoint | toprope | …
  style_label  TEXT NOT NULL,     -- as The Topo writes it ('Red point')
  comment      TEXT,
  updated_at   INTEGER NOT NULL,
  deleted      INTEGER NOT NULL DEFAULT 0,
  rev          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX topo_ticks_rev ON topo_ticks (rev);

-- MoonBoard climbs, copied from the MoonBoard app's logbook.
CREATE TABLE moon_climbs (
  id          TEXT PRIMARY KEY,  -- date|name|angle: a re-import updates rather than adds
  ymd         TEXT NOT NULL,
  name        TEXT NOT NULL,
  setter      TEXT NOT NULL,
  grade_font  TEXT NOT NULL,     -- the problem's grade, Font
  grade_v     TEXT NOT NULL,     -- and V
  my_font     TEXT,              -- mine, when I gave one
  outcome     TEXT NOT NULL,     -- flash | top | attempt
  tries       INTEGER NOT NULL,
  label       TEXT NOT NULL,     -- MoonBoard's own words ('Flashed', '> 3 tries')
  angle       INTEGER NOT NULL,  -- degrees
  board       TEXT NOT NULL,     -- the hold set, e.g. 'MoonBoard Masters 2019'
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX moon_climbs_rev ON moon_climbs (rev);

-- The person's setup and choices, by name, as JSON. Schema 1 keeps these whole; the training
-- refactor (schema 2, TRAINING.md) moves the hangboard setup into its own tables.
--   hangboard   workouts, boards per place, hanging holds per place, last board per place
--   prefs       gym, climb type, grade systems, projects (route ids)
CREATE TABLE settings (
  id          TEXT PRIMARY KEY,  -- hangboard | prefs
  value       TEXT NOT NULL,     -- JSON
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX settings_rev ON settings (rev);
