package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
	"github.com/infocus7/scan/backend/internal/apply"
	"github.com/infocus7/scan/backend/internal/db"
	"github.com/infocus7/scan/backend/internal/migrate"
	"github.com/infocus7/scan/backend/internal/natsjs"
	"github.com/infocus7/scan/backend/internal/state"
	wsb "github.com/infocus7/scan/backend/internal/ws"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/cors"
)

type snapshotResponse struct {
	Seq     int64       `json:"seq"`
	TakenAt string      `json:"takenAt"`
	Nodes   interface{} `json:"nodes"`
	Edges   interface{} `json:"edges"`
}

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

func main() {
	addr := ":8080"
	if v := os.Getenv("PORT"); v != "" {
		addr = ":" + v
	}
	// Run migrations if PG_DSN is provided
	if dsn := os.Getenv("PG_DSN"); dsn != "" {
		if err := runMigrations(dsn); err != nil {
			log.Fatalf("migration error: %v", err)
		}
	}
	var nurl string
	if v := os.Getenv("NATS_URL"); v != "" {
		nurl = v
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := natsjs.EnsureStream(ctx, nurl); err != nil {
			log.Fatalf("nats bootstrap error: %v", err)
		}
		log.Println("nats: stream KUBE-DELTA ensured")
	}

	r := chi.NewRouter()
	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	hot := state.NewHotState()
	r.Get("/api/v1/snapshot", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		snap := hot.BuildSnapshot()
		_ = json.NewEncoder(w).Encode(snap)
	})

	bus := wsb.NewBus()
	r.Get("/api/v1/stream", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("ws upgrade error: %v", err)
			return
		}
		defer conn.Close()
		bus.Add(conn)
		defer bus.Remove(conn)

		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			_ = conn.WriteJSON(map[string]any{"seq": 0, "ops": []any{}})
		}
	})

	// Build kube client once (optional; you may rebuild per-req if desired)
	kube, kubeErr := wsb.BuildKubeClient()
	if kubeErr != nil {
		log.Printf("kube client init failed: %v (logs endpoint will 503)", kubeErr)
	}
	// Logs endpoint: ws stream of pod container logs
	r.Get("/api/v1/logs", func(w http.ResponseWriter, r *http.Request) {
		if kubeErr != nil || kube == nil {
			http.Error(w, "kube unavailable", http.StatusServiceUnavailable)
			return
		}
		wsb.StreamPodLogs(w, r, upgrader, kube)
	})

	handler := cors.AllowAll().Handler(r)

	// Start consumer after ensuring stream
	if nurl != "" {
		clusterId := os.Getenv("CLUSTER_ID")
		if clusterId == "" {
			clusterId = "default"
		}
		ctx, _ := context.WithCancel(context.Background())
		// optional periodic snapshot persistence if PG_DSN is set
		var pool *pgxpool.Pool
		if dsn := os.Getenv("PG_DSN"); dsn != "" {
			pctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			var err error
			pool, err = pgxpool.New(pctx, dsn)
			if err == nil {
				go func() {
					t := time.NewTicker(10 * time.Second)
					defer t.Stop()
					for range t.C {
						snap := hot.BuildSnapshot()
						_ = db.SaveSnapshot(context.Background(), pool, clusterId, snap.Seq, snap.Nodes, snap.Edges)
					}
				}()
			}
		}
		_ = apply.Start(ctx, nurl, clusterId, hot, bus)
	}

	log.Printf("SCAN backend listening on %s", addr)
	if err := http.ListenAndServe(addr, handler); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

func runMigrations(dsn string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return err
	}
	defer pool.Close()

	return migrate.Run(ctx, pool)
}
