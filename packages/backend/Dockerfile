FROM rust:1.93.1-bookworm AS development
WORKDIR /app
ENV BIND_ADDR=0.0.0.0:4930
COPY Cargo.toml Cargo.lock ./
COPY docs/openapi.json docs/openapi.json
COPY packages/db/Cargo.toml packages/db/Cargo.toml
COPY packages/db/src packages/db/src
COPY packages/db/migrations packages/db/migrations
COPY packages/db/seed packages/db/seed
COPY packages/backend/Cargo.toml packages/backend/Cargo.toml
COPY packages/backend/src packages/backend/src
RUN cargo fetch --locked
CMD ["cargo", "run", "--locked", "--bin", "orderlah"]

FROM development AS build
RUN cargo build --release --locked --workspace

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates libssl3 && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 orderlah && useradd --uid 10001 --gid orderlah --no-create-home orderlah \
    && mkdir -p /data/uploads /app && chown -R orderlah:orderlah /data /app
WORKDIR /app
ENV BIND_ADDR=0.0.0.0:4930 UPLOAD_DIR=/data/uploads
COPY --from=build /app/target/release/orderlah /usr/local/bin/orderlah
COPY --from=build /app/target/release/orderlah-db /usr/local/bin/orderlah-db
COPY packages/backend/scripts/start.sh /app/start.sh
RUN chmod +x /app/start.sh
USER orderlah
EXPOSE 4930
HEALTHCHECK --interval=30s --timeout=3s CMD ["orderlah", "healthcheck"]
CMD ["/app/start.sh"]
