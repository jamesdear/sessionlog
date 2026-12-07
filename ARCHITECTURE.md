# How SessionLog fits together

```
  phone app ─────────────────────────────┐   X-Login: the climber's sign-in
                                         ▼   Authorization: the data token (the phone has it)
  browser ──► website (Caddy, web/) ──► data server (FastAPI, server/) ──► routes.db (gyms, sign-ins, usage)
              /data/* adds the token          │                         └► people/<person>.db (one per person)
              /session/* sign-in              └ grades, gyms, sync, download
```

## The app (`app/`)

Expo (React Native) and TypeScript; one code base for Android, iOS and the web. Metro picks
`X.web.ts` over `X.ts` on the web.

- `src/ours/`: the app's screens and features (sessions, places, home, training, accounts).
- `src/store/`: what's on the device. Climbs (`records.ts`), sessions, preferences: zustand
  stores kept in MMKV (`localStorage` on the web), each with a queue of changes for each backend.
- `src/personal/`: getting data in and out: sync with the person's database (`server.ts`,
  `sync.ts`), the Google Sheet copy, downloads, adding from a file, data exports from other
  apps (`exports/`).
- `src/api/`: talking to the data server: sign-in (`session*.ts`), gym data (`gym*.ts`), gym
  building (`gymEdit.ts`).
- `src/data/hooks.ts`: gym data as React hooks, cached (stale while it's being read again).
- `src/lib/`: pure code: grades, dates, the level score (`level.ts`).

Tests are plain node scripts (`scripts/test-*.mts`), with the bits of React Native they touch
mocked (`scripts/mocks/`). `npm test` runs them all.

## The data server (`server/`)

FastAPI and SQLite, one process. `app.py` puts it together.

- `accounts.py`: SessionLog's sign-in: Google, or a code by email. Sessions are `sl_` tokens.
  `INVITE_ONLY` (default on) limits it to an allowlist.
- `access.py`: the website's gate: Caddy asks `/access` whether a login may through.
- `me.py`, `person_db.py`, `schema/`: each person's own database: sync, download, restore.
  [DATA.md](DATA.md).
- `gym.py`: gym data as the app reads it (venues, routes, zones, floor plans, grades).
- `gyms.py`: gyms built by climbers: making and editing, history, undo, claims.
- `grades.py`: the grade table.
- `api_keys.py`: keys for scripts to read (or write) as yourself.
- `usage.py`, `feedback.py`: who uses the site (for admins), and bug reports.
- `people.py`: admins invite people and give the `private` (other services) and `admin` roles (rules in `access.py`).
- `google_auth.py`, `spreadsheet.py`: the Google Sheet copy and the `.xlsx` download.

Tests: `uv run pytest -q`.

## The website (`web/`)

The app built for the web (`expo export`) behind Caddy. The page never holds the data token:
Caddy checks the climber's login with the data server (`/access`) and adds the token itself.
`deploy.sh` builds and deploys it; `deploy.sh --local` runs it in Docker.

## Add-ons

The server and app have a few places where other sources of climbs can plug in (`access.EXTERNAL`,
`gym.UPSTREAM`, `connectors.py` in the server; `src/ours/sources` in the app). SessionLog as
published has none; they're there for importers and linked accounts that need a server side.
