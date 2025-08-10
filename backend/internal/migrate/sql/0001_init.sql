-- Embedded copy of initial schema to run at backend startup
CREATE TABLE IF NOT EXISTS config (
  id         TEXT PRIMARY KEY,
  payload    JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scene_snapshots (
  cluster_id TEXT NOT NULL,
  seq        BIGINT NOT NULL,
  taken_at   TIMESTAMPTZ NOT NULL,
  payload    BYTEA NOT NULL,
  PRIMARY KEY (cluster_id, seq)
);

CREATE TABLE IF NOT EXISTS nodes (
  cluster_id  TEXT NOT NULL,
  id          TEXT NOT NULL,
  kind        TEXT NOT NULL,
  namespace   TEXT,
  name        TEXT,
  owner_id    TEXT,
  node_name   TEXT,
  status      JSONB NOT NULL,
  metrics     JSONB NOT NULL,
  updated_seq BIGINT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cluster_id, id)
);
CREATE INDEX IF NOT EXISTS idx_nodes_cluster_kind_ns ON nodes (cluster_id, kind, namespace);
CREATE INDEX IF NOT EXISTS idx_nodes_updatedseq ON nodes (cluster_id, updated_seq);

CREATE TABLE IF NOT EXISTS edges (
  cluster_id  TEXT NOT NULL,
  src_id      TEXT NOT NULL,
  dst_id      TEXT NOT NULL,
  rel         TEXT NOT NULL,
  updated_seq BIGINT NOT NULL,
  PRIMARY KEY (cluster_id, src_id, dst_id, rel)
);

CREATE TABLE IF NOT EXISTS applied_rv (
  cluster_id TEXT NOT NULL,
  uid        TEXT NOT NULL,
  last_rv    TEXT NOT NULL,
  PRIMARY KEY (cluster_id, uid)
);


