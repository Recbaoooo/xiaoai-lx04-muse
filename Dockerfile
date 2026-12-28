FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -r -u 1000 -m -s /usr/sbin/nologin app

WORKDIR /app/homelab-panel

COPY homelab-panel/requirements-docker.txt ./requirements-docker.txt
RUN pip install --no-cache-dir -r requirements-docker.txt

COPY homelab-panel/ ./

ENV LX04_DATA_DIR=/app/data
RUN mkdir -p /app/data/mascot /app/data/backgrounds \
    && chown -R app:app /app

USER app

EXPOSE 8088

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8088/api/dashboard', timeout=3)" || exit 1

# Single worker only (config, history, collector caches, and WS bridge are in-memory)
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8088"]
