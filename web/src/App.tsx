import { useEffect, useState } from 'react'

export default function App() {
  const [health, setHealth] = useState('unknown')
  useEffect(() => {
    fetch('/healthz')
      .then(r => r.text())
      .then(t => setHealth(t))
      .catch(() => setHealth('unreachable'))
  }, [])

  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', padding: 24 }}>
      <h1>KSA (Kubernetes Space Agency)</h1>
      <p>Backend health: <strong>{health}</strong></p>
      <p>Renderer scaffold ready. Scene and data wiring will be implemented in Phase F.</p>
    </div>
  )
}


