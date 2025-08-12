# KSA (Kubernetes Space Agency) — v1 Design Document
_Last updated: 2025-08-10T21:27:22Z_

## 0) Vision & Goals
**Vision:** A k9s-like visualizer that renders Kubernetes as a living galaxy, with logical and physical views, real-time updates, and a straightforward path to multi-cluster and time-travel.

**v1 Goals**
- Single-cluster deployment (but carry `clusterId`, default `"default"`).
- In-cluster controller publishes deltas to **NATS JetStream**.
- Backend materializes hot state, persists snapshots & indexes to **Postgres**.
- Web UI renders snapshot + live deltas (Three.js), logical/physical toggles.
- Clear pathway to multi-cluster and replay without contract changes.

---

## 1) Architecture Overview
```
K8s API -> Controller (informers) -> JetStream (ksa.<clusterId>.deltas)
      -> Backend (consumer) -> Hot state (in-mem) + Snapshots/Indexes (Postgres)
      -> Renderer (HTTP snapshot + WebSocket stream)
```
**Cluster Identity:** Keep `clusterId` in every record/message (v1 default = `"default"`).

**Components**
- Controller (Go): client-go informers, builds compact deltas, publishes to JetStream.
- Backend (Go): consumes, applies idempotently, snapshots to Postgres, serves API.
- Renderer (Web): React + TypeScript + Three.js; subscribes to `/stream`, loads `/snapshot`.

---

## 2) Stack Choices
- **Language**: Go (Controller/Backend), TypeScript (Renderer).
- **Key Libraries (Go)**: client-go (informers), nats.go (JetStream), pgx (Postgres), chi (HTTP), websocket (nhooyr.io or gorilla), prometheus/client_golang (self-metrics).
- **Renderer**: React + Three.js (WebGL), plan to abstract scene to enable WebGPU swap later.

---

## 3) Data Contracts

### 3.1 Controller → JetStream (delta)
Subject: `ksa.<clusterId>.deltas`

```json
{
  "clusterId": "default",
  "producerId": "controller-7b9c",
  "ts": "2025-08-10T17:02:11Z",
  "ops": [
    {
      "op": "upsert",
      "kind": "Pod",
      "uid": "b3f...",
      "rv": "1234567",
      "ns": "payments",
      "name": "api-7c8d-42lpn",
      "owner": {"kind":"ReplicaSet","uid":"a1e..."},
      "nodeName": "ip-10-0-1-23",
      "phase": "Running",
      "restartCount": 0,
      "metrics": {"cpu_m": 42, "mem_mb": 128}
    },
    { "op":"delete", "kind":"Pod", "uid":"c9a...", "rv":"1234568" }
  ]
}
```
**Ordering:** rely on JetStream stream sequence per subject.  
**Idempotency:** de-dupe by `(clusterId, uid, rv)`; ignore stale `rv`.

### 3.2 Backend → Renderer
**Snapshot** — `GET /api/v1/snapshot?clusterId=default&view=logical|physical`
```json
{
  "seq": 912345,
  "takenAt": "2025-08-10T17:06:22Z",
  "nodes": [
    {"id":"Pod:b3f","kind":"Pod","ns":"payments","name":"api-7c8d-42lpn","pos":[0.5,1.2,-3.4],"style":{"size":1.1,"color":"#66f"},"metrics":{"cpu_m":42,"mem_mb":128}}
  ],
  "edges": [
    {"from":"Deployment:a1e","to":"Pod:b3f","rel":"owns"}
  ]
}
```
**Live stream** — `WS /api/v1/stream?clusterId=default`  
Messages:
```json
{ "seq": 912346, "ops": [ {"op":"upsert","id":"Pod:b3f","style":{"size":1.2}}, {"op":"delete","id":"Pod:c9a"} ] }
```

---

## 4) Storage (Postgres)

### Tables
```sql
CREATE TABLE IF NOT EXISTS config (
  id         TEXT PRIMARY KEY,
  payload    JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scene_snapshots (
  cluster_id TEXT NOT NULL,
  seq        BIGINT NOT NULL,
  taken_at   TIMESTAMPTZ NOT NULL,
  payload    BYTEA NOT NULL,                -- gzip'd JSON of {nodes, edges, styles, seq}
  PRIMARY KEY (cluster_id, seq)
);

CREATE TABLE IF NOT EXISTS nodes (
  cluster_id TEXT NOT NULL,
  id         TEXT NOT NULL,                 -- "Kind:UID" (stable synthetic OK)
  kind       TEXT NOT NULL,
  namespace  TEXT,
  name       TEXT,
  owner_id   TEXT,
  node_name  TEXT,
  status     JSONB NOT NULL,
  metrics    JSONB NOT NULL,
  updated_seq BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cluster_id, id)
);
CREATE INDEX IF NOT EXISTS idx_nodes_cluster_kind_ns ON nodes (cluster_id, kind, namespace);
CREATE INDEX IF NOT EXISTS idx_nodes_updatedseq ON nodes (cluster_id, updated_seq);

CREATE TABLE IF NOT EXISTS edges (
  cluster_id TEXT NOT NULL,
  src_id     TEXT NOT NULL,
  dst_id     TEXT NOT NULL,
  rel        TEXT NOT NULL,
  updated_seq BIGINT NOT NULL,
  PRIMARY KEY (cluster_id, src_id, dst_id, rel)
);

CREATE TABLE IF NOT EXISTS applied_rv (
  cluster_id TEXT NOT NULL,
  uid        TEXT NOT NULL,
  last_rv    TEXT NOT NULL,
  PRIMARY KEY (cluster_id, uid)
);
```

**Snapshot cadence**: every 5–10s or 1000 messages; keep last 50 per cluster.

---

## 5) Visual Mapping

### Logical view (default)
- Cluster → Universe
- **Namespace → Galaxy**
- Workload (Deployment/StatefulSet/DaemonSet/Job/CronJob) → Star
- **Pod → Planet**
- **Container → Moon** (expand on demand)
- Service route → Wormhole
- Ingress/Gateway → Portal

### Physical view
- Cluster → Universe
- **Node → Galaxy**
- Pod → Planet (scheduled on galaxy)
- Container → Moon
- Traffic edges (optional Prometheus/Envoy)

**Overlays**: health, utilization, age, topology tint (zone/region).

---

## 6) Controller (Go) — Outline
- Shared informers for Namespaces, Nodes, Deployments, ReplicaSets, StatefulSets, DaemonSets, Jobs, CronJobs, Services, EndpointSlice, Pods, Ingress.
- Build tiny ops (upsert/delete) with minimal fields; batch by N ops or 50ms.
- Publish to JetStream subject `ksa.<clusterId>.deltas`.
- Backpressure: bounded queue; drop-oldest counter + metrics if NATS unavailable.

---

## 7) Backend (Go) — Outline
- Durable JetStream consumer per `clusterId` (Explicit ACKs, MaxAckPending=1024).
- Apply loop: decode → idempotent check `(uid, rv)` → upsert/delete nodes/edges → update `applied_rv` → maybe snapshot → ACK.
- Hot state: in-memory map `{nodes, edges, seq}` for quick snapshots.
- API: chi router; `/api/v1/snapshot`, `/api/v1/stream`, optional `/api/v1/query/...`.
- Compression: gzip snapshots; WS ping/keepalive.

---

## 8) Renderer (Web) — Outline
- Initialize from `/snapshot`, then connect `/stream` and apply ops.
- Three.js scene; toggles for logical/physical layouts.
- HUD: search, focus, filter by ns/kind/labels.
- On-select side panel: resource metadata, metrics; defer Secrets to counts only.

---

## 9) Security & RBAC
- Controller SA: read-only (`get,list,watch`) on watched resources; no writes.
- Backend: no K8s API perms (uses NATS + Postgres).
- Renderer: read-only HTTP to backend.
- Dev: `kubectl port-forward`; Prod: Ingress + OIDC (later).

---

## 10) Deployment
**Helm values (core)**
```yaml
global:
  clusterId: "default"

controller:
  image: ghcr.io/you/ksa-controller:v0.1.0
  env:
    - name: CLUSTER_ID
      value: "{{ .Values.global.clusterId }}"
    - name: NATS_URL
      valueFrom: {'{'} secretKeyRef: {'}} name: nats-creds, key: url {{'} {'}'}

backend:
  image: ghcr.io/you/ksa-backend:v0.1.0
  replicas: 1
  env:
    - name: CLUSTER_ID
      value: "{{ .Values.global.clusterId }}"
    - name: PG_DSN
      valueFrom: {'{'} secretKeyRef: {'}} name: pg-dsn, key: dsn {{'} {'}'}
    - name: NATS_URL
      valueFrom: {'{'} secretKeyRef: {'}} name: nats-creds, key: url {{'} {'}'}
    - name: SNAPSHOT_INTERVAL_SEC
      value: "10"

renderer:
  image: ghcr.io/you/ksa-renderer:v0.1.0

postgres:
  external: true

nats:
  external: true
```

**Dev access**: `kubectl port-forward svc/ksa-backend 8080:80` → open `http://localhost:8080`

---

## 11) CRDs (config only)
```yaml
apiVersion: ksa.io/v1alpha1
kind: KsaConfig
metadata: {'}} name: default {{'}
spec:
  includeSelectors: []
  excludeNamespaces: ["kube-system","kube-public"]
  renderer:
    layoutMode: "logical"
    colorScheme: "metrics"
---
apiVersion: ksa.io/v1alpha1
kind: KsaLayout
metadata: {'}} name: pins {{'}
spec:
  pins:
    - ref: {'}} kind: "Deployment", namespace: "payments", name: "api" {{'}
      position: {'}} x: 12.3, y: -4.2, z: 7.8 {{'}
```

---

## 12) Work Plan to v1 (Agent-Ready TODOs)

### Phase A — Repo & Scaffolding
- [ ] Create monorepo structure:
  ```
  /controller
  /backend
  /web
  /charts
  /deploy/dev (compose/kind)
  /migrations
  ```
- [ ] Initialize Go modules (`controller`, `backend`) and TS project for `/web`.
- [ ] Add CI (lint, build, unit tests, Docker images).

### Phase B — Data Contracts & Migrations
- [ ] Lock JSON schemas for Controller→JS and Backend→UI.
- [ ] Write SQL migrations in `/migrations/0001_init.sql` with tables above.
- [ ] Add migration runner to backend (on start).

### Phase C — JetStream & Postgres Bootstrap
- [ ] Provision NATS JetStream (dev compose, cluster later).
- [ ] Create stream `KUBE-DELTA` with subject `ksa.*.deltas`, MaxAge=72h.
- [ ] Provision Postgres (dev compose or operator); create `pg-dsn` Secret.

### Phase D — Controller (MVP)
- [ ] Implement informers for Pods, Deployments, ReplicaSets, Nodes, Namespaces, Services, EndpointSlice.
- [ ] Transform events into compact ops (upsert/delete) w/ `(uid, rv)`.
- [ ] Batch publish to JS every 50ms or 256 ops, whichever first.
- [ ] Export Prometheus metrics (events/sec, dropped_ops, publish_latency).

### Phase E — Backend (MVP)
- [ ] JetStream durable consumer per `clusterId`, explicit ACKs.
- [ ] Idempotent apply loop: `applied_rv` check; upsert/delete `nodes`, `edges`; update `updated_seq`.
- [ ] Snapshot builder; gzip; insert into `scene_snapshots` on cadence.
- [ ] HTTP API: `/api/v1/snapshot`, `/api/v1/stream` (WS), basic `/healthz`.
- [ ] Metrics: apply_latency, js_lag, snapshot_bytes, ws_clients.

### Phase F — Renderer (MVP)
- [ ] React app scaffold; load snapshot; connect WS; apply ops.
- [ ] Three.js scene with logical/physical toggles.
- [ ] Basic camera controls, search, select, side panel (name, ns, phase, cpu/mem).
- [ ] Keyboard shortcuts (focus namespace, toggle overlays).

### Phase G — Helm & Dev UX
- [ ] Helm charts for controller, backend, renderer; values: `clusterId`, URLs, creds.
- [ ] Kind or k3d script to boot NATS+PG+stack for local testing.
- [ ] `make dev`: port-forward backend, auto-reload renderer.

### Phase H — Hardening
- [ ] Add EndpointSlice, StatefulSet, DaemonSet, Jobs/CronJobs watchers.
- [ ] Add metrics-server integration for live CPU/mem (optional Prometheus join).
- [ ] Backpressure tests; JS outage recovery; snapshot restore on cold start.
- [ ] RBAC least-privilege and docs.

**Done = v1**: stable snapshot/stream, usable UI, basic overlays, single cluster.

---

## 13) Open Questions (track in issues)
- Should renderer fetch logs/describe on demand (proxy to K8s) or keep backend K8s-agnostic?
- Layout determinism: do we persist positions (CRD `KsaLayout`) or recompute each session?
- Traffic edges: join Prom/Envoy now or defer to v1.1?

---

## 14) Appendix — Local Dev Compose
```yaml
services:
  nats:
    image: nats:2.10
    command: ["-js"]
    ports: ["4222:4222","8222:8222"]
  postgres:
    image: postgres:16
    environment: {'}} POSTGRES_PASSWORD: dev {{'}
    ports: ["5432:5432"]
  backend:
    build: ./backend
    environment:
      PG_DSN: postgres://postgres:dev@postgres:5432/postgres?sslmode=disable
      NATS_URL: nats://nats:4222
    ports: ["8080:8080"]
```
