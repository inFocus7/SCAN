import { useEffect, useState } from 'react'
import { fetchSnapshot, openStream, fetchHealth } from './api'
import type { Snapshot, StreamMsg } from './types'
import Scene from './Scene'

export default function App() {
  const [health, setHealth] = useState('unknown')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)

  useEffect(() => {
    fetchHealth()
      .then(t => setHealth(t))
      .catch(() => setHealth('unreachable'))

    fetchSnapshot().then(setSnapshot).catch(() => {})

    const close = openStream((m: StreamMsg) => {
      if (!m?.ops) return
      setSnapshot(prev => {
        if (!prev) return prev
        let nodes = [...prev.nodes]
        for (const op of m.ops) {
          if (op.op === 'upsert' && op.id) {
            // ensure node exists in snapshot
            const idx = nodes.findIndex(n => n.id === op.id)
            if (idx === -1) nodes.push({ id: op.id, kind: op.id.split(':')[0] })
          } else if (op.op === 'delete' && op.id) {
            nodes = nodes.filter(n => n.id !== op.id)
          }
        }
        return { ...prev, seq: m.seq, nodes }
      })
    })
    return () => close()
  }, [])

  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', padding: 24, position: 'relative' }}>
      <h1>KSA (Kubernetes Space Agency)</h1>
      <p>Backend health: <strong>{health}</strong></p>
      <Scene snapshot={snapshot} selectedId={selectedId} onSelect={setSelectedId} onHover={(info, p) => {
        if (!info) { setHover(null); return }
        const text = `${info.kind || ''} ${info.ns ? info.ns + '/' : ''}${info.name || info.id}`.trim()
        setHover({ text, x: p.x, y: p.y })
      }} />
      {selectedId && (
        <div style={{ position: 'absolute', right: 16, top: 80, width: 260, background: 'rgba(22,22,30,0.95)', color: 'white', padding: 12, borderRadius: 6 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Selected</div>
          <div style={{ wordBreak: 'break-word', fontSize: 12 }}>{selectedId}</div>
          <div style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}>Hints: press R to reset camera, F to focus selected</div>
        </div>
      )}
      {hover && (
        <div style={{ position: 'fixed', left: hover.x + 12, top: hover.y + 12, background: 'rgba(20,20,30,0.9)', color: 'white', padding: '6px 8px', borderRadius: 4, pointerEvents: 'none', fontSize: 12 }}>
          {hover.text}
        </div>
      )}
    </div>
  )
}


