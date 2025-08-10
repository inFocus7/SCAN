package ws

import (
	"encoding/json"
	"log"
	"sync"

	"github.com/gorilla/websocket"
)

type Bus struct {
	mu    sync.RWMutex
	conns map[*websocket.Conn]struct{}
}

func NewBus() *Bus {
	return &Bus{conns: make(map[*websocket.Conn]struct{})}
}

func (b *Bus) Add(c *websocket.Conn) {
	b.mu.Lock()
	b.conns[c] = struct{}{}
	b.mu.Unlock()
}

func (b *Bus) Remove(c *websocket.Conn) {
	b.mu.Lock()
	delete(b.conns, c)
	b.mu.Unlock()
}

func (b *Bus) Broadcast(v any) {
	msg, err := json.Marshal(v)
	if err != nil {
		return
	}
	b.mu.RLock()
	defer b.mu.RUnlock()
	for c := range b.conns {
		if err := c.WriteMessage(websocket.TextMessage, msg); err != nil {
			log.Printf("ws write error: %v", err)
			// best-effort; actual removal happens on handler close
		}
	}
}
