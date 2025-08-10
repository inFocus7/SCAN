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

    const close = openStream((_m: StreamMsg) => {
      // Future: apply ops to scene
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


