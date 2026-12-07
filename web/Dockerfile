# Built by web/deploy.sh, which exports the app to web/dist first.
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY dist /srv
EXPOSE 8080
