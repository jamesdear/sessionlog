# SessionLog

A climbing logbook that's yours. Log sessions at the gym, on the board, outdoors and on the
hangboard; see what you climbed and how it's going. Your data is a single SQLite file you can
download, query and run yourself. Gyms keep their routes up to date on it, and where a gym
doesn't, the climbers who climb there can.

- **Phone first.** An Expo (React Native) app for Android, iOS and the web.
- **Your data is yours.** You can see all of it and take all of it, any time. Each person's
  climbs, sessions and training live in their own SQLite database on the server, synced to their devices, downloadable at any time as `.db`
  or `.xlsx` ([DATA.md](DATA.md)).
- **Gyms, kept up to date.** A gym can claim its page and put up its walls and routes as it
  sets them; its changes show as the gym's. Where a gym doesn't, anyone who climbs there can,
  the way diners review a restaurant. Every change is kept and anyone can undo one, but nobody
  can lock a gym's page or take it down.
- **Bring your climbs with you.** Any app that keeps your climbs has to give you a copy when
  you ask (in the UK and EU, it's your right to data portability). SessionLog reads those
  copies: today Griptonite's; more to come ([adding an importer](CONTRIBUTING.md#importers)).

## Layout

| | |
|---|---|
| `app/` | the app (Expo, TypeScript): phone and web from one code base |
| `server/` | the data server (Python, FastAPI, SQLite): sign-in, each person's database, gyms |
| `web/` | the website: the built app behind Caddy, which stands between the page and the data server |
| `scripts/` | tests and tools (`node --no-warnings scripts/test-all.mts`) |

[ARCHITECTURE.md](ARCHITECTURE.md) says how it fits together; [SELF_HOSTING.md](SELF_HOSTING.md)
how to run your own.

## Running it

```sh
# the data server, on http://localhost:8000 (GTM_DEV=1: sign-in codes go to its log, not by email)
cd server && GTM_TOKEN=dev GTM_DEV=1 INVITE_ONLY=0 uv run uvicorn app:app --port 8000

# the website in front of it, on http://localhost:8080 (needs Docker)
(cd app && npm install && cp src/api/secrets.example.ts src/api/secrets.ts)
GTM_TOKEN=dev DATA_URL=http://host.docker.internal:8000 web/deploy.sh --local
```

`npm run web` (in `app/`) runs the app alone, with hot reload: it keeps everything on the
device until it can reach a data server.

Tests: `cd server && uv run pytest -q`, then `cd app && npx tsc --noEmit && npm test`.

## Licences

- The code: [GNU AGPL v3](LICENSE). If you run a changed SessionLog for other people, they
  get your changes' source too.
- Gym data (gyms, walls, routes, floor plans built here): [ODbL 1.0](DATA_LICENSE.md), so it
  stays open whoever builds on it.
- Your own data is yours. SessionLog keeps it to run the service for you, and you can download
  or delete it whenever you like.
- Fonts: Barlow and Barlow Condensed (SIL Open Font License 1.1).

SessionLog is independent. Other apps and services are named here only to say what it can read.
