FROM rust:1.82-slim AS builder
WORKDIR /app
COPY Cargo.toml ./
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/loci-remote-relay /usr/local/bin/loci-remote-relay
ENV PORT=8787
EXPOSE 8787
CMD ["loci-remote-relay"]
