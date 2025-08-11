import { useEffect, useMemo, useRef, useState } from 'react'
import type { Snapshot } from '../types'
import { openContainerLogs } from '../api'

export default function LogsPanel({ snapshot, selectedId }: { snapshot: Snapshot | null; selectedId: string | null }) {
  const isContainerSel = !!selectedId && selectedId.includes('/c/')
  const podId = useMemo(() => (isContainerSel ? selectedId!.split('/c/')[0] : null), [isContainerSel, selectedId])
  const containerName = useMemo(() => (isContainerSel ? selectedId!.split('/c/')[1] : null), [isContainerSel, selectedId])
  const pod = useMemo(() => (snapshot && podId ? snapshot.nodes.find(n => n.id === podId) : null) as any, [snapshot, podId])

  const [status, setStatus] = useState<'connecting' | 'online' | 'offline'>('offline')
  const [autoScroll, setAutoScroll] = useState(true)
  const [wrap, setWrap] = useState(true)
  const [lines, setLines] = useState<string[]>([])
  const viewRef = useRef<HTMLDivElement | null>(null)
  const closerRef = useRef<() => void>(() => {})

  // autoscroll when content grows
  useEffect(() => {
    if (!autoScroll) return
    const el = viewRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [lines, autoScroll])

  // start/stop logs stream on container selection changes
  useEffect(() => {
    // clear latest content and stop any existing stream
    setLines([])
    closerRef.current?.()
    closerRef.current = () => {}
    if (!pod || !containerName) { setStatus('offline'); return }
    const ns = pod.ns || 'default'
    const podName = pod.name || ''
    if (!podName || !ns) { setStatus('offline'); return }
    const closer = openContainerLogs({ ns, pod: podName, container: containerName, onChunk: (t) => {
      // append chunk, split on newlines but keep partials simple by just splitting
      const parts = t.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
      setLines(prev => {
        const next = prev.slice()
        for (let i = 0; i < parts.length; i++) {
          const line = parts[i]
          if (line.length === 0 && i === parts.length - 1) continue
          next.push(line)
        }
        // optional soft cap to avoid unbounded growth
        if (next.length > 5000) next.splice(0, next.length - 5000)
        return next
      })
    }, onStatus: (s) => setStatus(s) })
    closerRef.current = closer
    return () => { closer() }
  }, [pod?.id, pod?.ns, pod?.name, containerName])

  if (!isContainerSel || !pod || !containerName) return null

  return (
    <div className="hud" style={{ padding: 12, marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div className="hud-title">System Logs</div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ fontSize: 12, opacity: 0.8 }}>system logs: <span style={{ color: 'var(--accent-2)' }}>{status}</span></div>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center' }}>
            <input className="chk" type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} />
            Auto-scroll
          </label>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center' }}>
            <input className="chk" type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
            Word wrap
          </label>
        </div>
      </div>
      <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 6 }}>ns: {pod.ns || 'default'} | pod: {pod.name} | container: {containerName}</div>
      <div
        ref={viewRef}
        className={`log-view hud-grid`}
        style={{
          border: '1px solid var(--accent)',
          background: 'var(--surface)',
          maxHeight: 280,
          overflowY: 'auto',
          overflowX: wrap ? 'hidden' : 'auto',
          padding: 8,
          whiteSpace: wrap ? 'pre-wrap' : 'pre',
          wordBreak: wrap ? 'break-word' : 'normal',
        }}>
        {lines.length === 0 ? (
          <div style={{ opacity: 0.6 }}>No logs yet...</div>
        ) : (
          lines.map((ln, i) => (
            <div key={i} style={{ fontFamily: 'inherit' }}>{ln}</div>
          ))
        )}
      </div>
    </div>
  )
}


