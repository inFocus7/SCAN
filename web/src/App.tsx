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

  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', padding: 24 }}>
      <h1>KSA (Kubernetes Space Agency)</h1>
      <p>Backend health: <strong>{health}</strong></p>
      <Scene snapshot={snapshot} />
    </div>
  )
}


