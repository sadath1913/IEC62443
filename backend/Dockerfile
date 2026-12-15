# Backend image used by the api / worker / beat services in docker-compose.yml.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
# Strip CRLF (Windows checkouts) so the shebang line works inside the Linux container
RUN sed -i 's/\r$//' /app/docker-entrypoint.sh && chmod +x /app/docker-entrypoint.sh

# The app runs as an unprivileged user. The entrypoint starts as root only long enough to
# fix ownership of the host-mounted media/backups folders, then drops to `appuser`
# (setpriv) before running anything. Redis/PostgreSQL stay on the private network.
RUN useradd --create-home appuser && mkdir -p /app/media /app/backups && chown -R appuser:appuser /app

EXPOSE 8000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
