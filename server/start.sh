#!/bin/sh
# Starts the data server.
set -e
exec uvicorn app:app --host 0.0.0.0 --port 8080 --proxy-headers
