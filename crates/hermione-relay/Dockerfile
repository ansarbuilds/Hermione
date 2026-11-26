# The Hermione relay as a small image. Build from the crates folder, since the
# relay uses hermione-sync next to it:
#
#   docker build -f crates/hermione-relay/Dockerfile -t hermione-relay crates
#   docker run -p 8787:8787 -v hermione-relay:/data hermione-relay
#
# It speaks plain HTTP; put TLS in front (docs/relay.md).

FROM rust:1.90-slim-bookworm AS build
WORKDIR /src
COPY hermione-sync hermione-sync
COPY hermione-relay hermione-relay
RUN cargo build --release --locked --manifest-path hermione-relay/Cargo.toml

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 relay && mkdir /data && chown relay /data
COPY --from=build /src/hermione-relay/target/release/hermione-relay /usr/local/bin/hermione-relay
USER relay
ENV HERMIONE_RELAY_ADDR=0.0.0.0:8787 HERMIONE_RELAY_DB=/data/relay.sqlite3
VOLUME /data
EXPOSE 8787
CMD ["hermione-relay"]
