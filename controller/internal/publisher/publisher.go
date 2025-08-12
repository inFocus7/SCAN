package publisher

import (
	"encoding/json"
	"time"

	nats "github.com/nats-io/nats.go"
)

type Delta struct {
	ClusterID  string        `json:"clusterId"`
	ProducerID string        `json:"producerId"`
	Ts         string        `json:"ts"`
	Ops        []interface{} `json:"ops"`
}

type Publisher struct {
	nc *nats.Conn
	js nats.JetStreamContext
}

func New(natsURL string) (*Publisher, error) {
	nc, err := nats.Connect(natsURL, nats.Name("scan-controller"))
	if err != nil {
		return nil, err
	}
	js, err := nc.JetStream()
	if err != nil {
		nc.Close()
		return nil, err
	}
	return &Publisher{nc: nc, js: js}, nil
}

func (p *Publisher) Close() error {
	return p.nc.Drain()
}

func (p *Publisher) PublishDelta(clusterId string, ops []interface{}) error {
	d := Delta{
		ClusterID:  clusterId,
		ProducerID: "controller",
		Ts:         time.Now().UTC().Format(time.RFC3339),
		Ops:        ops,
	}
	b, _ := json.Marshal(d)
	subj := "scan." + clusterId + ".deltas"
	_, err := p.js.Publish(subj, b)
	return err
}
