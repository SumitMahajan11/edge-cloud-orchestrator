# Stage 1: Builder
FROM rust:1.100.0-alpine AS builder
RUN apk add --no-cache musl-dev musl-utils openssl-dev openssl-libs-static pkgconfig git

WORKDIR /app

# Copy Cargo files for dependency caching
COPY Cargo.toml Cargo.lock ./
COPY benches ./benches
# Create a dummy main.rs to build dependencies
RUN mkdir src && echo "fn main() {}" > src/main.rs
RUN cargo build --release --target x86_64-unknown-linux-musl
RUN rm -rf src/

# Copy real source and build
COPY src ./src
RUN touch src/main.rs
RUN cargo build --release --target x86_64-unknown-linux-musl

# Create state directory owned by non-root user
RUN mkdir -p /data && chown -R 10001:10001 /data

# Stage 2: Runner
FROM scratch AS runner
WORKDIR /

# Copy state directory and static binary from builder
COPY --chown=10001:10001 --from=builder /data /data
COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/edge-agent /agent

# Optional: Copy CA certs if agent makes HTTPS requests
# COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/

USER 10001:10001

ENTRYPOINT ["/agent"]
