FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/homelab-panel

COPY homelab-panel/requirements-docker.txt ./requirements-docker.txt
RUN pip install --no-cache-dir -r requirements-docker.txt

COPY homelab-panel/ ./

ENV LX04_DATA_DIR=/app/data
RUN mkdir -p /app/data/mascot /app/data/backgrounds

EXPOSE 8088

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8088"]
