import { useEffect, useState } from 'react'
import { fetchSnapshot, openStream, fetchHealth } from './api'
import type { Snapshot, StreamMsg } from './types'
import Scene from './Scene'
import './index.css'
import { applyPalette, palettes } from './ui/theme'
import GrainOverlay from './ui/GrainOverlay'
import DetailsPanel from './ui/DetailsPanel'

export default function App() {
  const [health, setHealth] = useState('offline')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)

  useEffect(() => {
    applyPalette(0)
    fetchHealth()
      .then(t => setHealth(t === 'ok' ? 'online' : t))
      .catch(() => setHealth('offline'))

    fetchSnapshot().then(setSnapshot).catch(() => {})

    const close = openStream((m: StreamMsg) => {
      if (!m?.ops || m.ops.length === 0) return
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
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'g') setGrain(g => !g) }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); close() }
  }, [])

  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [paletteIdx, setPaletteIdx] = useState(0)
  const [grain, setGrain] = useState(true)
  const [selectedPos, setSelectedPos] = useState<[number, number, number] | null>(null)
  return (
    <div style={{ padding: 16, position: 'relative' }}>
      <GrainOverlay enabled={grain} />
      <div className="hud" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="hud-title">KSA — Kubernetes Space Agency</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <select className="btn" value={paletteIdx} onChange={e => { const i = Number(e.target.value); setPaletteIdx(i); applyPalette(i) }}>
              {palettes.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
            </select>
            <button className="btn" onClick={() => setGrain(g => !g)}>Grain: {grain ? 'On' : 'Off'} (G)</button>
          </div>
        </div>
        <div style={{ opacity: 0.8, fontSize: 12 }}>Backend: <span style={{ color: 'var(--accent-2)' }}>{health}</span></div>
      </div>
      <div style={{ border: '2px solid var(--accent)' }} >
        <Scene snapshot={snapshot} selectedId={selectedId} onSelect={setSelectedId} onSelectedPosition={setSelectedPos} onHover={(info, p) => {
          if (!info) { setHover(null); return }
          const text = `${info.kind || ''} ${info.ns ? info.ns + '/' : ''}${info.name || info.id}`.trim()
          setHover({ text, x: p.x, y: p.y })
        }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
        <div className="hud hud-grid" style={{ padding: 12 }}>
          <div className="hud-title" style={{ marginBottom: 8 }}>Selection</div>
          {!selectedId ? (
            <div style={{ opacity: 0.8, fontSize: 12 }}>Click a resource to select. Keys: R reset camera, F focus selection, G grain overlay.</div>
          ) : (
            <div style={{ wordBreak: 'break-word', fontSize: 12 }}>
              {selectedId}
              {selectedPos && <div style={{ marginTop: 6, opacity: 0.8 }}>Location: [{selectedPos.map(n => n.toFixed(1)).join(', ')}]</div>}
              {selectedId && snapshot && (() => { const n = snapshot.nodes.find(x => x.id === selectedId); return n?.ns ? <div>Namespace: {n.ns}</div> : null })()}
            </div>
          )}
        </div>
        <DetailsPanel snapshot={snapshot} selectedId={selectedId} onFocus={setSelectedId} />
      </div>
      {hover && (
        <div style={{ position: 'fixed', left: hover.x + 12, top: hover.y + 12, background: 'var(--surface)', color: 'var(--text)', padding: '6px 8px', border: '1px solid var(--accent)', boxShadow: '0 0 0 1px var(--grid) inset', pointerEvents: 'none', fontSize: 12 }}>
          {hover.text}
        </div>
      )}
    </div>
  )
}


