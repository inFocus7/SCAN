# Contributing to SCAN

Thanks for helping build SCAN (Slow Cluster Atlas Navigator)! This guide covers local builds and dev deployment to a Kubernetes cluster.

## Prerequisites
- Go 1.22+
- Node 20+
- Docker (and optionally kind)
- kubectl

## Repo layout
- `controller` (Go): K8s informers → JetStream deltas
- `backend` (Go): consumes deltas, snapshots to Postgres, HTTP/WS API
- `web` (TS/React): Three.js renderer scaffold
- `deploy/dev`: Docker compose (local NATS, Postgres, Backend)
- `deploy/k8s`: Development manifests (Namespace, NATS, Postgres, Backend, Controller, Web)
- `migrations`: SQL schema (also embedded in backend at startup)

## Building
Use the Makefile to build images and (optionally) load them into kind.

Configurable variables:
- `REPO` (default `ghcr.io/infocus7`)
- `VERSION` (default `v0.1.0`)
- `KIND_CLUSTER` (default `kind`)

Examples:
```sh
# Build all images: backend, controller, web
make build
# Custom repo and version
authenticate-to-your-repo && REPO=ghcr.io/you VERSION=v0.1.1 make build

# Build and load into kind
make kind-build-and-load
# Or just load already built tags into a specific cluster
KIND_CLUSTER=my-kind make kind-load
```

## Local dev (docker compose)
```sh
cd deploy/dev
docker compose up --build
# Backend on :8080, NATS on :4222 (monitoring :8222), Postgres on :5432
```

## Kubernetes dev deployment
These manifests are development-only (no persistence/security hardening).

1) Apply infra and namespace
```sh
kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/nats.yaml
kubectl apply -f deploy/k8s/postgres.yaml
kubectl -n ksa get pods   # wait until Ready
```

2) Apply secrets (update values as needed)
```sh
kubectl apply -f deploy/k8s/secrets.example.yaml
# Uses:
#  NATS_URL: nats://nats.ksa.svc:4222
#  PG_DSN:   postgres://postgres:dev@postgres.ksa.svc:5432/postgres?sslmode=disable
```

3) Apply apps
```sh
kubectl apply -f deploy/k8s/backend.yaml
kubectl apply -f deploy/k8s/web.yaml
kubectl apply -f deploy/k8s/controller.yaml
```

4) Verify and test
```sh
kubectl -n ksa get pods,svc
# Backend health
kubectl -n ksa port-forward svc/ksa-backend 8080:80
curl http://localhost:8080/healthz
# Web static
kubectl -n ksa port-forward svc/ksa-web 8081:80
open http://localhost:8081
# Optional: NATS monitoring
kubectl -n ksa port-forward svc/nats 8222:8222
open http://localhost:8222
```

## Iterating on images
If you changed code and bumped `VERSION`:
- For kind: `make kind-build-and-load` then re-apply Deployments or roll them:
```sh
kubectl -n ksa rollout restart deploy/ksa-backend
kubectl -n ksa rollout restart deploy/ksa-controller
kubectl -n ksa rollout restart deploy/ksa-web
```
- For remote cluster: push images to your `REPO` and update image tags in manifests if needed, then apply or rollout restart.

## Environment variables
- Backend:
  - `PORT` (default `8080`)
  - `PG_DSN`: Postgres DSN (migrations run on startup if set)
  - `NATS_URL`: NATS connection URL (stream `KUBE-DELTA` ensured on startup)
  - `CLUSTER_ID`: default `default`
- Controller:
  - `NATS_URL` (required): NATS connection URL
  - `CLUSTER_ID`: default `default`

## Notes
- Dev NATS and Postgres are included for convenience; use operators/charts and persistent storage for real environments.
- The backend currently ensures the JetStream stream exists. The durable consumer/apply loop is added in a later phase.
- The renderer is scaffolded and will wire to snapshot/stream in its phase.

---
For more details, see `ksa-v1-design.md`.
