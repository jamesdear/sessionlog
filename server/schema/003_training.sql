-- Schema 3: training (TRAINING.md). Hangboard, pickups and gym work become one model: sets of
-- an exercise, on an item of kit at a place. A set keeps raw facts (what, on what, how heavy,
-- how long or how many, bodyweight then), and names are copied on so it reads on its own.
--
-- Hangboard sets are copied in (same ids, same updated_at, so a device's own copy matches),
-- and keep being copied as they arrive: phones on older app versions still log hang_sets until
-- they're updated. hang_sets stays as it was (copy, don't move).
--
-- The training setup (kit per place, your workouts and exercises, bodyweight) is kept whole for
-- now, as JSON in settings, id 'training' (beside 'hangboard', the setup from before).

CREATE TABLE training_sets (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL,     -- sessions.id
  ts                INTEGER NOT NULL,  -- when the set started
  workout_id        TEXT,              -- null for a set done outside a workout
  workout_name      TEXT,
  block_id          TEXT,              -- the block within the workout (a hangboard step's id)
  block_name        TEXT,
  exercise_id       TEXT NOT NULL,     -- hang, pickup, pullup… or one of your own (ex…)
  exercise_name     TEXT NOT NULL,
  grip              TEXT,              -- as shown, e.g. 'Half crimp', when the exercise has one
  equipment_id      TEXT NOT NULL,     -- the item: '<board>@<place>' for a known board, else eq…
  equipment_name    TEXT NOT NULL,
  equipment_type_id TEXT NOT NULL,     -- hangboard, hanging-holds, pickup-block, pullup-bar, dumbbell…
  position_id       TEXT,              -- the hold, edge or rung, when the item has them
  position_name     TEXT,
  depth_mm          REAL,              -- the position's depth, as known then
  hand              TEXT NOT NULL,     -- both | left | right
  load_kg           REAL NOT NULL,     -- body±: added (+) or taken off (−); external: the whole weight; body: 0
  load_mode         TEXT NOT NULL,     -- body± | external | body
  bodyweight_kg     REAL,              -- bodyweight then, when known
  reps              INTEGER NOT NULL,  -- the target: reps in the set
  on_s              REAL,              -- timed: seconds each rep is held; null = counted
  off_s             REAL,              -- timed: seconds between reps
  done              INTEGER NOT NULL,  -- reps done in full
  failed_at_s       REAL,              -- seconds into the rep let go of or put down, if one was
  notes             TEXT,
  updated_at        INTEGER NOT NULL,
  deleted           INTEGER NOT NULL DEFAULT 0,
  rev               INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX training_sets_rev ON training_sets (rev);
CREATE INDEX training_sets_session ON training_sets (session_id);
CREATE INDEX training_sets_ts ON training_sets (ts);

-- a hangboard set as a training set: a hang, on the board at the place of its session
CREATE VIEW hang_as_training AS
SELECT
  h.id, h.session_id, h.ts, h.workout_id, h.workout_name, h.step_id AS block_id, h.step_name AS block_name,
  'hang' AS exercise_id, 'Hang' AS exercise_name, NULLIF(h.grip, '') AS grip,
  h.board_id || '@' || COALESCE(
    (SELECT CASE WHEN s.venue_id IS NOT NULL THEN s.venue_id WHEN s.venue_name = 'Home' THEN 'home' ELSE 'other' END FROM sessions s WHERE s.id = h.session_id),
    'other') AS equipment_id,
  CASE WHEN h.board_name != '' THEN h.board_name WHEN h.board_id = 'hanging' THEN 'Hanging holds' ELSE h.board_id END AS equipment_name,
  CASE h.board_id WHEN 'hanging' THEN 'hanging-holds' ELSE 'hangboard' END AS equipment_type_id,
  NULLIF(h.hold_id, '') AS position_id, NULLIF(h.hold_name, '') AS position_name, h.edge_mm AS depth_mm,
  h.hand, h.load_kg, 'body±' AS load_mode, NULL AS bodyweight_kg,
  h.reps, h.hang_s AS on_s, h.rest_s AS off_s, h.done, h.failed_at_s, h.notes,
  h.updated_at, h.deleted, h.rev
FROM hang_sets h;

INSERT INTO training_sets SELECT * FROM hang_as_training WHERE deleted = 0;

-- hangboard sets from phones not yet updated: copied as they come
CREATE TRIGGER hang_sets_to_training AFTER INSERT ON hang_sets WHEN NEW.deleted = 0
BEGIN
  INSERT OR REPLACE INTO training_sets SELECT * FROM hang_as_training WHERE id = NEW.id;
END;
CREATE TRIGGER hang_sets_to_training_changed AFTER UPDATE ON hang_sets WHEN NEW.deleted = 0
BEGIN
  INSERT OR REPLACE INTO training_sets SELECT * FROM hang_as_training WHERE id = NEW.id;
END;
CREATE TRIGGER hang_sets_to_training_deleted AFTER UPDATE ON hang_sets WHEN NEW.deleted = 1
BEGIN
  UPDATE training_sets SET
    deleted = 1, updated_at = NEW.updated_at, rev = NEW.rev,
    session_id = '', ts = 0, workout_id = NULL, workout_name = NULL, block_id = NULL, block_name = NULL,
    exercise_id = '', exercise_name = '', grip = NULL, equipment_id = '', equipment_name = '', equipment_type_id = '',
    position_id = NULL, position_name = NULL, depth_mm = NULL, hand = '', load_kg = 0, load_mode = '', bodyweight_kg = NULL,
    reps = 0, on_s = NULL, off_s = NULL, done = 0, failed_at_s = NULL, notes = NULL
  WHERE id = NEW.id;
END;
