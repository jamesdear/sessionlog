FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /srv
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY app.py gym.py gyms.py grades.py access.py accounts.py usage.py people.py feedback.py api_keys.py google_auth.py me.py person_db.py spreadsheet.py start.sh ./
COPY schema ./schema
ENV GTM_DB=/data/routes.db PATH="/srv/.venv/bin:$PATH"
EXPOSE 8080
CMD ["./start.sh"]
