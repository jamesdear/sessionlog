# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Before a pull request

```sh
cd server && uv run pytest -q
cd app && npx tsc --noEmit && npx eslint src && npm test
```

CI runs the same, plus a web build and its screens at phone size.

- **Phone first.** Design and check every screen at phone width (about 390 px) before anything
  wider.
- **Plain words.** Say what something is or does, in the words a climber would use. No jargon on
  screen, and none in comments either when a plain word will do.
- **Small, explainable rules.** The level score is a score, not a prediction: every number in
  it is a choice that can be explained in a sentence (`app/src/lib/level.ts`).
- **Your data is a file.** Anything a person logs goes in their database, with a migration in
  `server/schema/` when the shape changes ([DATA.md](DATA.md)).
- **Tests next to the change.** Server: `server/test_*.py`. App: a `scripts/test-*.mts`,
  added to `scripts/test-all.mts`.

## Importers

An importer reads another app's data export: the copy of your data an app has to give you when
you ask. They live in `app/src/personal/exports/`, one file per app, and are pure functions from
the export's files to SessionLog climbs (see `griptonite.ts`). They run in the browser: the
export never goes to the server, only the climbs that come out of it.

To add one:
1. Make a small, made-up export of the same shape. **Never commit a real one**, yours
   included: it's someone's personal data.
2. Write the importer and its test in `scripts/test-imports.mts`.
3. Recognise its files in `app/src/personal/exports/pick.web.ts`.

Importers read exports people asked for and were given. SessionLog doesn't scrape other
services or use their private APIs.

## Gym data

Gyms, walls, routes and floor plans built on SessionLog are shared under ODbL
([DATA_LICENSE.md](DATA_LICENSE.md)). Contributions to gym data, through the app or otherwise,
are shared on those terms.

## Licence

By contributing code you agree that it's under the project's licence, the
[GNU AGPL v3](LICENSE).
