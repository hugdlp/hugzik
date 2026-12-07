# Outil Rust bliss-analyze, puis worker Python avec ffmpeg (Debian 13, comme le Pi).
FROM rust:1-slim-trixie AS build
WORKDIR /src
COPY analyze/Cargo.toml ./
COPY analyze/src ./src
RUN cargo build --release

FROM python:3.12-slim-trixie
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir httpx==0.28.1
COPY --from=build /src/target/release/bliss-analyze /usr/local/bin/bliss-analyze
COPY worker.py watchdog.py /app/
USER nobody
CMD ["python", "-u", "/app/worker.py"]
