FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.13-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation gosu \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pyproject.toml README.md jobbird.toml ./
COPY jobbird/ ./jobbird/
RUN pip install --no-cache-dir '.[browser]'
COPY --from=web /web/dist ./web/dist
RUN useradd --create-home jobbird && mkdir -p /var/data && chown jobbird:jobbird /var/data
COPY scripts/container-entrypoint.sh /usr/local/bin/jobbird-entrypoint
RUN chmod +x /usr/local/bin/jobbird-entrypoint
ENV JOBBIRD_DB=/var/data/jobbird.db JOBBIRD_TASTE=/var/data/taste.md \
    JOBBIRD_FACTS=/var/data/facts.md PROFILE_PATH=/var/data/cv-master.md JOBBIRD_CHROME=/usr/bin/chromium JOBBIRD_ROOT=/app \
    JOBBIRD_PDF_NO_SANDBOX=1
EXPOSE 8765
ENTRYPOINT ["jobbird-entrypoint"]
CMD ["jobbird", "serve", "--host", "0.0.0.0", "--port", "8765"]
