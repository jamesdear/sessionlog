# Running your own SessionLog

Two small services: the data server (`server/`) and the website in front of it (`web/`). Both
run anywhere Docker does; the files here deploy them to [Fly](https://fly.io).

## The data server

```sh
cd server
fly launch --no-deploy --copy-config        # once: pick a name; it makes the app and its volume
fly secrets set GTM_TOKEN=$(openssl rand -hex 32)
fly deploy
```

Settings (`fly secrets set NAME=value`):

| | |
|---|---|
| `GTM_TOKEN` | the data token: the website and phone builds send it. Required. |
| `INVITE_ONLY` | `0` lets anyone who signs in use it. Default `1`: only addresses on the allowlist (`python access.py add someone@example.com`). |
| `ADMINS` | emails (comma-separated) that are admins always: site activity, bug reports, gym claims, and Account → People, where they invite people and make more admins. |
| `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` | Google sign-in and the Google Sheet copy. `GOOGLE_TOKEN_KEY` is a Fernet key (`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`). |
| `CF_ACCOUNT_ID`, `CF_EMAIL_TOKEN`, `MAIL_FROM` | sending sign-in codes by email (Cloudflare Email). Without them, signing in by email is off (with `GTM_DEV=1`, for trying it out, codes go to the log instead). |

Everything is in the volume at `/data`: `routes.db` (gyms, sign-ins, usage) and `people/` (one
database per person). Back that up.

## The website

```sh
cd web
fly launch --no-deploy --copy-config
fly secrets set GTM_TOKEN=<the data server's> DATA_URL=https://<your data server>.fly.dev
./deploy.sh
```

`web/.env` may set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (not a secret) for Google sign-in, and
`EXPO_PUBLIC_INVITE_ONLY=1` to say so on the sign-in page.

## The phone app

Copy `app/src/api/secrets.example.ts` to `secrets.ts` and set `DATA_URL` and `DATA_TOKEN` to your
data server, then build with EAS or `npx expo run:android`. Change the package name in
`app/app.json` to your own.

## Moving your data

Download your database from any SessionLog (Personal data → Download my data → SQLite), then
add it on yours (Personal data → Add from a database file).
