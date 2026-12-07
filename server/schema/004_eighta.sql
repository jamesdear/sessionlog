-- Schema 4: 8a.nu as a linked outdoor account (server/eighta.py, app/src/ours/eighta). Like the
-- other outdoor ticks, a copy of what's logged there, sent up whole and read back where the
-- account isn't linked. 8a.nu leaves out projects and repeats, so every row is a first send.

CREATE TABLE eighta_ticks (
  id          TEXT PRIMARY KEY,  -- '<platform>:<ascent id>', e.g. 'eight_a:11528010' (platform: eight_a | vertical_life)
  ymd         TEXT NOT NULL,     -- the day logged; 8a.nu keeps no time
  name        TEXT NOT NULL,
  grade       TEXT NOT NULL,     -- Font for boulders ('7B+'), French for routes ('7c')
  category    TEXT NOT NULL,     -- bouldering | sportclimbing
  style       TEXT NOT NULL,     -- onsight | flash | redpoint | toprope | go, or 8a.nu's own code
  tries       INTEGER,           -- null: not recorded
  crag        TEXT NOT NULL,
  sector      TEXT,              -- null for 8a.nu's 'Unknown Sector'
  area        TEXT,
  country     TEXT,
  rating      INTEGER,           -- 1–5 stars, null: not rated
  comment     TEXT,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 0
);
