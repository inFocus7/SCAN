package state

import (
	"sync"
	"time"
)

type NodeRecord struct {
	ID         string           `json:"id"`
	Kind       string           `json:"kind"`
	Namespace  string           `json:"ns,omitempty"`
	Name       string           `json:"name,omitempty"`
	OwnerID    string           `json:"owner_id,omitempty"`
	NodeName   string           `json:"node_name,omitempty"`
	Status     map[string]any   `json:"status"`
	Metrics    map[string]any   `json:"metrics"`
	Containers []map[string]any `json:"containers,omitempty"`
}

type EdgeRecord struct {
	From string `json:"from"`
	To   string `json:"to"`
	Rel  string `json:"rel"`
}

type Snapshot struct {
	Seq     int64        `json:"seq"`
	TakenAt string       `json:"takenAt"`
	Nodes   []NodeRecord `json:"nodes"`
	Edges   []EdgeRecord `json:"edges"`
}

type HotState struct {
	mu    sync.RWMutex
	seq   int64
	nodes map[string]NodeRecord
	edges map[string]EdgeRecord // key: from+"|"+to+"|"+rel
}

func NewHotState() *HotState {
	return &HotState{
		nodes: make(map[string]NodeRecord),
		edges: make(map[string]EdgeRecord),
	}
}

func (s *HotState) SetSeq(seq int64) {
	s.mu.Lock()
	s.seq = seq
	s.mu.Unlock()
}

func (s *HotState) NextSeq() int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.seq++
	return s.seq
}

func (s *HotState) ApplyUpsert(node NodeRecord) {
	s.mu.Lock()
	s.nodes[node.ID] = node
	s.mu.Unlock()
}

func (s *HotState) ApplyDelete(id string) {
	s.mu.Lock()
	delete(s.nodes, id)
	// Remove edges touching id
	for k, e := range s.edges {
		if e.From == id || e.To == id {
			delete(s.edges, k)
		}
	}
	s.mu.Unlock()
}

func (s *HotState) UpsertEdge(e EdgeRecord) {
	s.mu.Lock()
	key := e.From + "|" + e.To + "|" + e.Rel
	s.edges[key] = e
	s.mu.Unlock()
}

func (s *HotState) BuildSnapshot() Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	nodes := make([]NodeRecord, 0, len(s.nodes))
	for _, n := range s.nodes {
		nodes = append(nodes, n)
	}
	edges := make([]EdgeRecord, 0, len(s.edges))
	for _, e := range s.edges {
		edges = append(edges, e)
	}
	return Snapshot{
		Seq:     s.seq,
		TakenAt: time.Now().UTC().Format(time.RFC3339),
		Nodes:   nodes,
		Edges:   edges,
	}
}
