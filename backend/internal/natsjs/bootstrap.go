package natsjs

import (
	"context"
	"fmt"
	"time"

	nats "github.com/nats-io/nats.go"
)

// EnsureStream ensures the KUBE-DELTA stream exists with the correct subject.
func EnsureStream(ctx context.Context, natsURL string) error {
	nc, err := nats.Connect(natsURL,
		nats.Name("scan-backend"),
		nats.MaxReconnects(-1),
		nats.ReconnectWait(2*time.Second),
	)
	if err != nil {
		return err
	}
	defer nc.Drain()

	js, err := nc.JetStream()
	if err != nil {
		return err
	}

	cfg := &nats.StreamConfig{
		Name:     "KUBE-DELTA",
		Subjects: []string{"scan.*.deltas"},
		MaxAge:   72 * time.Hour,
		Storage:  nats.FileStorage,
		Replicas: 1,
	}

	if _, err := js.StreamInfo(cfg.Name); err != nil {
		if _, err := js.AddStream(cfg); err != nil {
			return fmt.Errorf("add stream: %w", err)
		}
		return nil
	}

	if _, err := js.UpdateStream(cfg); err != nil {
		return fmt.Errorf("update stream: %w", err)
	}
	return nil
}
