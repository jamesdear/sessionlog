-- Schema 2: a deleted entry keeps nothing but its id, when it was deleted, and that it was.
-- Until now a deletion only set deleted = 1, so the entry's notes and details stayed in the
-- file (and in downloads). From here the server clears them as it deletes (server/me.py);
-- this clears entries deleted before. Columns that can't be empty get '' or 0.

UPDATE bleau_ticks SET ymd = '', name = '', grade = '', my_grade = NULL, area_id = '', area_name = '', style = NULL, rating = NULL, remark = NULL WHERE deleted = 1;
UPDATE climbs SET ts = 0, outcome = '', tries = 0, venue_id = '', venue_name = '', route_id = '', route_name = NULL, route_color = '', route_zone = NULL, route_circuit = NULL, route_type = '', route_grade = '', route_gi = 0, route_system = NULL, points = NULL, is_repeat = 0, sport_type = NULL, rests_count = NULL, segments_count = NULL, notes = NULL, gt_id = NULL, gt_sig = NULL, gt_posted_at = NULL WHERE deleted = 1;
UPDATE hang_sets SET session_id = '', ts = 0, workout_id = '', workout_name = '', step_id = '', step_name = '', board_id = '', board_name = '', hold_id = '', hold_name = '', grip = '', edge_mm = NULL, load_kg = 0, hand = '', hang_s = 0, rest_s = 0, reps = 0, done = 0, failed_at_s = NULL, notes = NULL WHERE deleted = 1;
UPDATE moon_climbs SET ymd = '', name = '', setter = '', grade_font = '', grade_v = '', my_font = NULL, outcome = '', tries = 0, label = '', angle = 0, board = '' WHERE deleted = 1;
UPDATE sessions SET start_at = 0, end_at = NULL, venue_id = NULL, venue_name = NULL, notes = NULL WHERE deleted = 1;
UPDATE settings SET value = '' WHERE deleted = 1;
UPDATE topo_ticks SET ymd = '', path = '', name = '', grade = '', my_grade = NULL, crag = '', genre = '', style = '', style_label = '', comment = NULL WHERE deleted = 1;
