// The shapes gym data and the logbook come in (server/gym.py, personal/synth.ts).
export type ClimbType = 'BOULDER' | 'SPORT' | 'LEAD' | 'AUTOBELAY' | 'CIRCUIT';

export interface Paged<T> {
  metadata: { count: number; next: string | null; previous: string | null };
  data: T[];
}

export interface MediaRef {
  uuid: string;
  url: string;
}

export interface Venue {
  uuid: string;
  name: string;
  logo: MediaRef | null;
  description: string | null;
  city: string | null;
  country: string | null;
  coords: { lat: number; lng: number } | null;
  climb_types: ClimbType[];
  last_selection_timestamp: string | null;
  hidden: boolean;
  is_retired: boolean;
  /** Built by climbers on SessionLog (server/gyms.py): anyone can add and edit its routes. */
  community?: boolean;
  /** The gym has claimed its page, and it's been checked. */
  verified?: boolean;
}

export interface Zone {
  uuid: string;
  name: string;
  color: string | null;
  climb_type: ClimbType;
  routes_count: number;
}

export interface Circuit {
  uuid: string;
  name: string;
  colors?: string[];
  grade_system?: string;
  min_grade_value?: string;
  max_grade_value?: string;
}

export interface RouteAttempts {
  flash: boolean;
  count: number;
  successes: number;
  last_attempt_time: string | null;
  first_success_time: string | null;
  attempts_summary_encoded: string | null;
}

export interface RouteFeedback {
  average_star_rating: number | null;
  counts: { likes_count: number; star_ratings_count: number };
}

/** Full API route. Trimmed to RouteLite before caching. */
export interface ApiRoute {
  uuid: string;
  name: string | null;
  description: string | null;
  colors: string;
  start_time: string | null;
  scheduled_end_time: string | null;
  zone: { uuid: string; name: string } | null;
  circuit: Circuit | null;
  setters: { uuid: string; first_name?: string; last_name?: string }[];
  status: string;
  venue: string;
  climb_type: ClimbType;
  grade_internal: number | null;
  grade_value: string | number | null;
  grade_system: string | null;
  style: string | null;
  styles: string[] | null;
  skills: string[] | null;
  holds: string[] | null;
  successes_count: number;
  flashes_count: number;
  attempts_count: number;
  climbers_count: number;
  has_first_ascent: boolean;
  feedback: RouteFeedback | null;
  attempts: RouteAttempts | null;
  tag: { id: string; number: number | null; color: string | null } | null;
  height: number | null;
  auto_belay: boolean;
  map: string | null;
  map_position: { x: number; y: number } | null;
  beta_counts?: { count: number; pending_count: number } | null;
}

/** Compact route kept in memory / storage (≈5x smaller than ApiRoute). */
export interface RouteLite {
  id: string;
  venue: string;
  name: string | null;
  color: string;
  zoneId: string | null;
  zone: string | null;
  circuit: string | null;
  circuitColor: string | null;
  type: ClimbType;
  gi: number; // grade_internal (sort key)
  grade: string; // venue label
  system: string | null;
  styles: string[];
  holds: string[];
  skills: string[];
  setAt: string | null;
  endsAt: string | null;
  setters: string[];
  sends: number;
  flashes: number;
  climbers: number;
  stars: number | null;
  likes: number;
  fa: boolean;
  tag: number | null;
  description: string | null;
  height: number | null;
  mapId: string | null;
  mx: number;
  my: number;
  betas: number;
  // this user's server-side progress
  myFlash: boolean;
  mySends: number;
  myTries: number;
  myLast: string | null;
}

export interface VenueMap {
  uuid: string;
  name: string;
  width: number;
  height: number;
  available: boolean;
  routes_count: number;
}

export interface VenueDetail extends Venue {
  maps: VenueMap[];
  stats: { routes_count: number; circuits_count: number } | null;
  cover_media: MediaRef[] | null;
  opening_times_text: string[] | null;
  facilities: string[] | null;
  boulder_grade_system: string | null;
  sport_grade_system: string | null;
  location_info: string | null;
}

export interface Profile {
  uuid: string;
  email: string;
  name: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  picture_url: string | null;
  ability: Partial<Record<ClimbType, string | null>>;
  regular_climb_types: ClimbType[];
  boulder_ability_display_grade_system: string | null;
  boulder_ability_category: string | null;
  sport_ability_category: string | null;
  sport_ability_display_grade_system: string | null;
  stats: Partial<
    Record<
      ClimbType,
      {
        attempts_count: number;
        successes_count: number;
        flashes_count: number;
        total_score: number;
        global_ranking?: { position: number | null; score: number; category: string };
      }
    >
  >;
  creation_time: string;
}

export interface GradesResponse {
  mappings: Record<string, Record<string, number>>;
  custom_systems: Record<string, { label: string; pin_values?: Record<string, string> }>;
  [system: string]: unknown;
}

export interface LogbookMonth {
  summary: {
    total_score: number;
    attempts_count: number;
    best_grade_value: string | null;
    best_grade_internal: number | null;
  };
  days: {
    day: string; // YYYY-MM-DD
    total_score: number;
    attempts_count: number;
    climb_types: ClimbType[];
    best_grade_value: string | null;
    best_grade_internal: number | null;
    venues_count: number;
  }[];
  streaks: { start_date: string; end_date: string; days_count: number }[];
}

export interface DayAttempt {
  uuid: string;
  route: {
    uuid: string;
    name: string | null;
    climb_type: ClimbType;
    colors: string;
    grade_system: string | null;
    grade_value: string | null;
    zone: { uuid: string; name: string } | null;
    circuit: Circuit | null;
  };
  timestamp: string;
  success: boolean;
  count: number;
  is_repeat: boolean;
  is_first_attempt: boolean;
  score: number;
  // sport-only (null for boulders)
  sport_type?: string | null;
  segments_count?: number | null;
  rests_count?: number | null;
  used_last_hold?: boolean | null;
  duration?: number | null;
  notes?: string | null;
}

export interface DaySession {
  venue: { uuid: string; name: string; logo: MediaRef | null };
  attempts: DayAttempt[];
  summary: {
    total_score: number;
    attempts_count: number;
    successes_count: number;
    flashes_count: number;
    best_grade_value: string | null;
    average_grade_value: string | null;
    success_rate: number;
  };
}

export interface LogbookDay {
  prev_day: string | null;
  next_day: string | null;
  sessions: DaySession[];
}
