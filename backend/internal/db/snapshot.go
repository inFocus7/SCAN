package db

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type SnapshotPayload struct {
	Seq     int64       `json:"seq"`
	TakenAt string      `json:"takenAt"`
	Nodes   interface{} `json:"nodes"`
	Edges   interface{} `json:"edges"`
}

func gzipJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	enc := json.NewEncoder(gz)
	if err := enc.Encode(v); err != nil {
		_ = gz.Close()
		return nil, err
	}
	if err := gz.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func SaveSnapshot(ctx context.Context, pool *pgxpool.Pool, clusterId string, seq int64, nodes interface{}, edges interface{}) error {
	payload := SnapshotPayload{
		Seq:     seq,
		TakenAt: time.Now().UTC().Format(time.RFC3339),
		Nodes:   nodes,
		Edges:   edges,
	}
	blob, err := gzipJSON(payload)
	if err != nil {
		return err
	}
	_, err = pool.Exec(ctx, `INSERT INTO scene_snapshots (cluster_id, seq, taken_at, payload)
                              VALUES ($1, $2, now(), $3)
                              ON CONFLICT (cluster_id, seq) DO NOTHING`, clusterId, seq, blob)
	return err
}
