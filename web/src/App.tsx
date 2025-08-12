import { useEffect, useRef, useState } from 'react'
import { fetchSnapshot, openStream, fetchHealth, normalizeNode } from './api'
import type { Snapshot, StreamMsg } from './types'
import Scene from './Scene'
import './index.css'
import { applyPalette, palettes } from './ui/theme'
import GrainOverlay from './ui/GrainOverlay'
import DetailsPanel from './ui/DetailsPanel'
import LogsPanel from './ui/LogsPanel'

export default function App() {
  const [health, setHealth] = useState('offline')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)

  useEffect(() => {
    applyPalette(0)
    fetchHealth()
      .then(t => setHealth(t === 'ok' ? 'online' : t))
      .catch(() => setHealth('offline'))

    fetchSnapshot().then(setSnapshot).catch(() => {})

    const refreshTimer = { current: null as number | null }
    const scheduleHydrate = () => {
      if (refreshTimer.current !== null) return
      refreshTimer.current = window.setTimeout(() => {
        refreshTimer.current = null
        fetchSnapshot().then(s => setSnapshot(s)).catch(() => {})
      }, 300) as unknown as number
    }

    const close = openStream((m: StreamMsg) => {
      if (!m?.ops || m.ops.length === 0) return
      setSnapshot(prev => {
        if (!prev) return prev
        const idToNode = new Map(prev.nodes.map(n => [n.id, { ...n }]))
        for (const op of m.ops as any[]) {
          if (op.op === 'upsert') {
            const id = op.id as string | undefined
            if (!id) continue
            // Merge any provided fields; if minimal, create placeholder
            const existing = idToNode.get(id) || { id, kind: String(id).split(':')[0] }
            const maybeNode = ('kind' in op || 'name' in op || 'ns' in op || 'owner_id' in op || 'metrics' in op)
              ? normalizeNode({
                  id,
                  kind: op.kind || existing.kind,
                  ns: op.ns ?? op.namespace ?? existing.ns,
                  name: op.name ?? existing.name,
                  ownerId: op.ownerId ?? op.owner_id ?? existing.ownerId,
                  containers: op.containers ?? existing.containers,
                  metrics: op.metrics ?? existing.metrics,
                })
              : existing
            idToNode.set(id, { ...existing, ...maybeNode })
          } else if (op.op === 'delete') {
            const id = op.id as string | undefined
            if (!id) continue
            idToNode.delete(id)
          }
        }
        // Note: keep order stable by id to help deterministic layouts
        const nodes = Array.from(idToNode.values()).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        return { ...prev, seq: m.seq, nodes }
      })
      // Hydrate once after burst of upserts to fill in any missing fields
      scheduleHydrate()
    })
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'g') setGrain(g => !g) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      close()
      const t = (refreshTimer.current as unknown as number) || null
      if (t) clearTimeout(t)
    }
  }, [])

  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [paletteIdx, setPaletteIdx] = useState(0)
  const [grain, setGrain] = useState(true)
  const [selectedPos, setSelectedPos] = useState<[number, number, number] | null>(null)
  const [fps, setFps] = useState<number | null>(null)
  return (
    <div style={{ padding: 16, position: 'relative' }}>
      <GrainOverlay enabled={grain} />
      <div className="hud" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="hud-title">SCAN — Slow Cluster Atlas Navigator</div>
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
        <Scene snapshot={snapshot} selectedId={selectedId} onSelect={setSelectedId} onSelectedPosition={setSelectedPos} onFPS={setFps} onHover={(info, p) => {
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
      <LogsPanel snapshot={snapshot} selectedId={selectedId} />
      {hover && (
        <div style={{ position: 'fixed', left: hover.x + 12, top: hover.y + 12, background: 'var(--surface)', color: 'var(--text)', padding: '6px 8px', border: '1px solid var(--accent)', boxShadow: '0 0 0 1px var(--grid) inset', pointerEvents: 'none', fontSize: 12 }}>
          {hover.text}
        </div>
      )}
      {fps !== null && (
        <div style={{ position: 'fixed', right: 16, bottom: 16, background: 'var(--surface)', color: 'var(--text)', padding: '6px 8px', border: '1px solid var(--accent)', boxShadow: '0 0 0 1px var(--grid) inset', fontSize: 12 }}>FPS: {fps}</div>
      )}
    </div>
  )
}


