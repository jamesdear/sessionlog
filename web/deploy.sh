#!/usr/bin/env bash
# Build the web app and deploy it with its proxy to Fly (see fly.toml).
#   web/deploy.sh            build + deploy
#   web/deploy.sh --local    build + run in Docker on http://localhost:8080 (needs GTM_TOKEN, DATA_URL)
# The Google web client id is read from web/.env (EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...), not secret.
set -euo pipefail
WEB="$(cd "$(dirname "$0")" && pwd)"
[ -f "$WEB/.env" ] && set -a && . "$WEB/.env" && set +a
cd "$WEB/../app"
rm -rf "$WEB/dist"
npx expo export --platform web --output-dir "$WEB/dist" >/dev/null
echo "▸ exported to web/dist"
cd "$WEB"
if [ "${1:-}" = "--local" ]; then
  docker build -q -t sessionlog-web . >/dev/null
  exec docker run --rm -p 8080:8080 -e GTM_TOKEN -e DATA_URL sessionlog-web
fi
fly deploy --ha=false
