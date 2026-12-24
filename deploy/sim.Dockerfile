# The fleet simulator: a static Go binary on a small base image.
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY sim/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/sim ./cmd/sim

FROM alpine:3.25
COPY --from=build /out/sim /usr/local/bin/sim
USER nobody
EXPOSE 8090
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=5 \
  CMD ["wget", "-qO-", "http://127.0.0.1:8090/healthz"]
CMD ["sim", "serve", "-addr", "0.0.0.0:8090"]
