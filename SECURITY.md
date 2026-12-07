# Security

SessionLog keeps people's climbing logs, so a hole matters even when it looks small.

## Reporting a problem

Please don't open a public issue. Use GitHub's private reporting instead: the repository's
**Security** tab → **Report a vulnerability**. You'll get a reply within a week.

Say what you found, how to reproduce it, and what someone could do with it. Please don't
access other people's data beyond what you need to show the problem, and give us a chance to
fix it before you tell anyone else.

## What's in scope

- The data server (`server/`): sign-in, each person's database, gym data, API keys.
- The website's proxy (`web/Caddyfile`).
- The app (`app/`), where it handles sign-in, files or other people's input (gym data and
  floor plans are written by anyone).

## How it's built to be safe

- The page never holds the data token; the website adds it after checking the climber's login.
- One SQLite file per person; nothing that reads one person's file is handed another's id.
- Files people add (a database, a data export) are read in their own browser, never opened on
  the server; their rows go in through the same checks as sync.
- Floor plans are checked to be drawing only, and are served so nothing in them can run.
