FROM golang:1.22 AS builder
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /out/ksa-controller ./cmd/controller

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=builder /out/ksa-controller /ksa-controller
USER nonroot:nonroot
ENTRYPOINT ["/ksa-controller"]


