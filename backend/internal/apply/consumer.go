package apply

import (
	"context"
	"encoding/json"
	"log"
	"time"

	nats "github.com/nats-io/nats.go"
	"github.com/you/ksa/backend/internal/state"
	wsb "github.com/you/ksa/backend/internal/ws"
)

type DeltaMessage struct {
	ClusterID  string          `json:"clusterId"`
	ProducerID string          `json:"producerId"`
	Ts         string          `json:"ts"`
	Ops        json.RawMessage `json:"ops"`
}

type op struct {
	Op    string `json:"op"`
	Kind  string `json:"kind"`
	UID   string `json:"uid"`
	RV    string `json:"rv"`
	NS    string `json:"ns"`
	Name  string `json:"name"`
	Phase string `json:"phase"`
	Owner struct {
		Kind string `json:"kind"`
		UID  string `json:"uid"`
	} `json:"owner"`
	Containers []string `json:"containers"`
}

func Start(ctx context.Context, natsURL, clusterId string, st *state.HotState, bus *wsb.Bus) error {
	nc, err := nats.Connect(natsURL, nats.Name("ksa-backend-consumer"))
	if err != nil {
		return err
	}
	js, err := nc.JetStream()
	if err != nil {
		return err
	}
	subj := "ksa." + clusterId + ".deltas"
	durable := "ksa-backend-" + clusterId
	_, _ = js.AddConsumer("KUBE-DELTA", &nats.ConsumerConfig{
		Durable:       durable,
		FilterSubject: subj,
		AckPolicy:     nats.AckExplicitPolicy,
		AckWait:       time.Minute,
		MaxAckPending: 1024,
	})
	sub, err := js.PullSubscribe(subj, durable, nats.BindStream("KUBE-DELTA"))
	if err != nil {
		return err
	}

	go func() {
		log.Printf("apply: consumer started for %s", subj)
		for {
			select {
			case <-ctx.Done():
				_ = sub.Drain()
				_ = nc.Drain()
				return
			default:
			}

			msgs, err := sub.Fetch(64, nats.MaxWait(2*time.Second))
			if err == nats.ErrTimeout {
				continue
			}
			if err != nil {
				log.Printf("apply: fetch err: %v", err)
				time.Sleep(300 * time.Millisecond)
				continue
			}
			for _, m := range msgs {
				var dm DeltaMessage
				if err := json.Unmarshal(m.Data, &dm); err != nil {
					log.Printf("apply: decode err: %v", err)
					_ = m.Ack()
					continue
				}
				var ops []op
				if err := json.Unmarshal(dm.Ops, &ops); err != nil {
					log.Printf("apply: ops decode err: %v", err)
					_ = m.Ack()
					continue
				}
				for _, o := range ops {
					id := o.Kind + ":" + o.UID
					switch o.Op {
					case "upsert":
						st.ApplyUpsert(state.NodeRecord{
							ID:        id,
							Kind:      o.Kind,
							Namespace: o.NS,
							Name:      o.Name,
							Status:    map[string]any{"phase": o.Phase},
							Metrics:   map[string]any{},
							OwnerID: func() string {
								if o.Owner.UID != "" {
									return o.Owner.Kind + ":" + o.Owner.UID
								}
								return ""
							}(),
							Containers: func() []map[string]any {
								arr := make([]map[string]any, 0, len(o.Containers))
								for _, c := range o.Containers {
									arr = append(arr, map[string]any{"name": c})
								}
								return arr
							}(),
						})
						if bus != nil {
							seq := st.NextSeq()
							bus.Broadcast(map[string]any{"seq": seq, "ops": []any{map[string]any{"op": "upsert", "id": id}}})
						}
					case "delete":
						st.ApplyDelete(id)
						if bus != nil {
							seq := st.NextSeq()
							bus.Broadcast(map[string]any{"seq": seq, "ops": []any{map[string]any{"op": "delete", "id": id}}})
						}
					}
				}
				_ = m.Ack()
			}
		}
	}()
	return nil
}
