# Your data

**A person's data can be taken anywhere, at any time, and run.** Their SessionLog database is
a file they can download, keep, query with any SQLite tool, and run SessionLog against
themselves.

1. **One self-contained file per person:** SQLite, with a documented schema
   (`server/schema/*.sql`, commented), versioned by `PRAGMA user_version`.
2. **Complete:** everything that's the person's: climbs, sessions, training sets, outdoor
   ticks, settings.
3. **No secrets in it:** sign-in tokens, Google grants and other credentials stay in the
   server's own database, never in the person's file.
4. **Not tied to one host:** nothing in the file depends on where it's hosted.

## Where it lives

```
phone (MMKV) ─┐
              ├─ sync (rows, updated_at, tombstones) ─► data server ─► <people>/<person>.db
web ──────────┘
Google Sheet ─ a write-only copy of what's ticked, if you want one
```

- The data server holds the master copy, one SQLite file per person, next to (never inside)
  the server's own database (gyms, sign-ins, usage).
- Devices keep a copy that works offline and sync rows with the server: ids, `updated_at`,
  newest wins, tombstones for deletions (`server/me.py`, `app/src/personal/server.ts`).

## The file

- One table per kind of record. Every row has an `id` (stable forever), its fields as columns,
  `updated_at` and `deleted` (a tombstone). Names are copied onto rows where it matters, so the
  file reads on its own.
- Migrations are numbered SQL files in `server/schema/`, run when newer code opens an older
  file, so an old download can always be brought up to date.
- A `meta` table holds the schema version and where the file came from.

## Taking it and bringing it

- **Download:** Personal data → Download my data, as `.xlsx` (a sheet per table) or `.db` (the
  file). The download is a consistent snapshot, never the live file mid-write.
- **Add from a file:** a `.db` from any SessionLog, read in the browser; its rows go in through
  the same checks as sync, newest wins row by row.
- **Bring climbs from another app:** its data export (what it has to give you when you ask),
  read in the browser (`app/src/personal/exports/`).
- **Run it yourself:** the server's Docker image and your file ([SELF_HOSTING.md](SELF_HOSTING.md)).
