import type { Snapshot, NodeRecord } from '../types'

function StatBar({ label, used01, req01, hide }: { label: string; used01?: number; req01?: number; hide?: boolean }) {
  const u = used01 ?? 0
  const r = req01 ?? 0
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 10, opacity: 0.8, marginBottom: 2 }}>{label}</div>
      <div className="hud-grid" style={{ height: 12, border: '1px solid var(--accent)', position: 'relative' }}>
        {/* limit track */}
        <div style={{ position: 'absolute', inset: 0, background: 'transparent' }} />
        {/* request */}
        {!hide && <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, r * 100)}%`, background: 'var(--accent-2)', opacity: 0.25 }} />}
        {/* used */}
        {!hide && <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, u * 100)}%`, background: 'var(--accent)', opacity: 0.85 }} />}
      </div>
    </div>
  )
}

export default function DetailsPanel({ snapshot, selectedId }: { snapshot: Snapshot | null; selectedId: string | null }) {
  if (!snapshot) return null
  const node = selectedId ? snapshot.nodes.find(n => n.id === selectedId || n.id === selectedId?.split('/c/')[0]) : undefined

  const children: NodeRecord[] = node ? snapshot.nodes.filter(n => n.ownerId === node.id) : []
  let cpuUsed = node?.metrics?.cpu_m ?? 0
  let memUsed = node?.metrics?.mem_mb ?? 0
  const cpuReq = node?.metrics ? (node.metrics as any).cpu_m_req ?? 0 : 0
  const cpuLim = node?.metrics ? (node.metrics as any).cpu_m_lim ?? 0 : 0
  const memReq = node?.metrics ? (node.metrics as any).mem_mb_req ?? 0 : 0
  const memLim = node?.metrics ? (node.metrics as any).mem_mb_lim ?? 0 : 0
  const norm = (used: number, lim: number) => lim > 0 ? used / lim : 0
  const fmt = (req: number, used: number, lim: number) => `[${Math.round(req)}:${Math.round(used)}/${lim > 0 ? Math.round(lim) : '∞'}]`

  // Deployment-level aggregation: sum child pods
  if (node && node.kind === 'Deployment') {
    const pods = snapshot.nodes.filter(n => n.kind === 'Pod' && n.ownerId === node.id)
    const agg = pods.reduce((a, p) => {
      const m: any = p.metrics || {}
      a.cpuUsed += m.cpu_m || 0; a.memUsed += m.mem_mb || 0
      a.cpuReq += m.cpu_m_req || 0; a.cpuLim += m.cpu_m_lim || 0
      a.memReq += m.mem_mb_req || 0; a.memLim += m.mem_mb_lim || 0
      return a
    }, { cpuUsed: 0, memUsed: 0, cpuReq: 0, cpuLim: 0, memReq: 0, memLim: 0 })
    cpuUsed = agg.cpuUsed; memUsed = agg.memUsed
    // @ts-ignore reassign local const via let above if needed
  }

  if (node) return (
    <div className="hud" style={{ padding: 12 }}>
      <div className="hud-title" style={{ marginBottom: 8 }}>{node.kind} {node.ns ? node.ns + '/' : ''}{node.name}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <div>CPU (m)</div>
            <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(cpuReq, cpuUsed, cpuLim)}</div>
          </div>
          <StatBar used01={norm(cpuUsed, Math.max(cpuReq, cpuLim))} req01={norm(cpuReq, Math.max(cpuReq, cpuLim))} hide={cpuLim <= 0} label='' />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
            <div>Mem (MB)</div>
            <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(memReq, memUsed, memLim)}</div>
          </div>
          <StatBar used01={norm(memUsed, Math.max(memReq, memLim))} req01={norm(memReq, Math.max(memReq, memLim))} hide={memLim <= 0} label='' />
          <div style={{ fontSize: 12, opacity: 0.8, marginTop: 6 }}>UID: {selectedId}</div>
        </div>
        <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
          <div className="hud-title" style={{ marginBottom: 6 }}>Children</div>
          {children.length === 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>None</div>}
          {children.map(c => (
            <div key={c.id} style={{ fontSize: 12, borderBottom: '1px solid var(--grid)', padding: '4px 0' }}>
              {c.kind} {c.ns ? c.ns + '/' : ''}{c.name}
            </div>
          ))}
        </div>
      </div>
      {node.kind === 'Pod' && node.containers?.length ? (
        <div style={{ marginTop: 10 }}>
          <div className="hud-title" style={{ marginBottom: 4 }}>Containers</div>
          {node.containers.map(c => (
            <div key={c.name} style={{ border: '1px solid var(--accent)', padding: 6, marginBottom: 6 }}>
              <div style={{ fontSize: 12, marginBottom: 4 }}>{c.name} {c.image ? <span style={{ opacity: 0.7 }}>({c.image})</span> : null}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <div>CPU (m)</div>
                <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(c.cpu_m_req ?? 0, (c as any).cpu_m_used ?? 0, c.cpu_m_lim ?? 0)}</div>
              </div>
              <StatBar used01={norm((c as any).cpu_m_used ?? 0, Math.max(1, c.cpu_m_lim ?? 1))} req01={norm(c.cpu_m_req ?? 0, Math.max(1, c.cpu_m_lim ?? 1))} hide={(c.cpu_m_lim ?? 0) <= 0} label='' />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                <div>Mem (MB)</div>
                <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(c.mem_mb_req ?? 0, (c as any).mem_mb_used ?? 0, c.mem_mb_lim ?? 0)}</div>
              </div>
              <StatBar used01={norm((c as any).mem_mb_used ?? 0, Math.max(1, c.mem_mb_lim ?? 1))} req01={norm(c.mem_mb_req ?? 0, Math.max(1, c.mem_mb_lim ?? 1))} hide={(c.mem_mb_lim ?? 0) <= 0} label='' />
            </div>
          ))}
        </div>
      ) : null}

      {node.kind === 'Container' && (
        <div style={{ marginTop: 10 }}>
          <div className="hud-title" style={{ marginBottom: 6 }}>Container Info</div>
          <div style={{ fontSize: 12, opacity: 0.8 }}>Parent Pod: {(node as any).podName || 'unknown'}</div>
          <div style={{ fontSize: 12, opacity: 0.8 }}>Image: {(node as any).image || 'n/a'}</div>
        </div>
      )}
    </div>
  )

  // No selection: show overall system summary (counts by kind and namespaces)
  const countsByKind = new Map<string, number>()
  for (const n of snapshot.nodes) countsByKind.set(n.kind, (countsByKind.get(n.kind) || 0) + 1)
  const nsSet = new Set(snapshot.nodes.map(n => n.ns || 'default'))
  return (
    <div className="hud" style={{ padding: 12 }}>
      <div className="hud-title" style={{ marginBottom: 8 }}>Cluster Overview</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
          <div className="hud-title" style={{ marginBottom: 6 }}>Kinds</div>
          {[...countsByKind.entries()].map(([k, v]) => (
            <div key={k} style={{ fontSize: 12, borderBottom: '1px solid var(--grid)', padding: '4px 0' }}>{k}: {v}</div>
          ))}
        </div>
        <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
          <div className="hud-title" style={{ marginBottom: 6 }}>Namespaces</div>
          {[...nsSet.values()].sort().map(ns => (
            <div key={ns} style={{ fontSize: 12, borderBottom: '1px solid var(--grid)', padding: '4px 0' }}>{ns}</div>
          ))}
        </div>
      </div>
    </div>
  )
}


