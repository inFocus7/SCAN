FROM golang:1.22 AS builder
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /out/scan-backend ./cmd/backend

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=builder /out/scan-backend /scan-backend
USER nonroot:nonroot
ENV PORT=8080
EXPOSE 8080
ENTRYPOINT ["/scan-backend"]


