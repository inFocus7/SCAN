package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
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

	r := chi.NewRouter()
	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	r.Get("/api/v1/snapshot", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		resp := snapshotResponse{Seq: 0, TakenAt: time.Now().UTC().Format(time.RFC3339), Nodes: []any{}, Edges: []any{}}
		_ = json.NewEncoder(w).Encode(resp)
	})

	r.Get("/api/v1/stream", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("ws upgrade error: %v", err)
			return
		}
		defer conn.Close()

		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				// lightweight keepalive message
				_ = conn.WriteJSON(map[string]any{"seq": 0, "ops": []any{}})
			}
		}
	})

	handler := cors.AllowAll().Handler(r)

	log.Printf("KSA Backend listening on %s", addr)
	if err := http.ListenAndServe(addr, handler); err != nil {
		log.Fatalf("server error: %v", err)
	}
}
