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

export default function DetailsPanel({ snapshot, selectedId, onFocus }: { snapshot: Snapshot | null; selectedId: string | null; onFocus?: (id: string | null) => void }) {
  if (!snapshot) return null
  const isNamespaceSel = !!selectedId && selectedId.startsWith('ns:')
  const isContainerId = !!selectedId?.includes('/c/')
  const node = !isNamespaceSel && selectedId ? snapshot.nodes.find(n => n.id === (isContainerId ? selectedId.split('/c/')[0] : selectedId)) : undefined

  const children: NodeRecord[] = node ? snapshot.nodes.filter(n => n.ownerId === node.id) : []
  let cpuUsed = node?.metrics?.cpu_m ?? 0
  let memUsed = node?.metrics?.mem_mb ?? 0
  const cpuReq = node?.metrics ? (node.metrics as any).cpu_m_req ?? 0 : 0
  const cpuLim = node?.metrics ? (node.metrics as any).cpu_m_lim ?? 0 : 0
  const memReq = node?.metrics ? (node.metrics as any).mem_mb_req ?? 0 : 0
  const memLim = node?.metrics ? (node.metrics as any).mem_mb_lim ?? 0 : 0
  const norm = (used: number, lim: number) => lim > 0 ? used / lim : 0
  const fmt = (req: number, used: number, lim: number) => `[${Math.round(req)}:${Math.round(used)}/${lim > 0 ? Math.round(lim) : 'inf'}]`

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

  if (node && isContainerId) {
    const containerName = selectedId!.split('/c/')[1]
    const cont = (node.containers || []).find(c => c.name === containerName)
    return (
      <div className="hud" style={{ padding: 12 }}>
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(node.id)}>&larr; Pod: {node.name}</button></div>
        <div className="hud-title" style={{ marginBottom: 8 }}>CONTAINER {containerName}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <div>CPU (m)</div>
              <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(cont?.cpu_m_req ?? 0, (cont as any)?.cpu_m_used ?? 0, cont?.cpu_m_lim ?? 0)}</div>
            </div>
            <StatBar used01={norm((cont as any)?.cpu_m_used ?? 0, Math.max(1, cont?.cpu_m_lim ?? 1))} req01={norm(cont?.cpu_m_req ?? 0, Math.max(1, cont?.cpu_m_lim ?? 1))} hide={(cont?.cpu_m_lim ?? 0) <= 0} label='' />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
              <div>Mem (MB)</div>
              <div style={{ opacity: 0.8, fontSize: 12 }}>{fmt(cont?.mem_mb_req ?? 0, (cont as any)?.mem_mb_used ?? 0, cont?.mem_mb_lim ?? 0)}</div>
            </div>
            <StatBar used01={norm((cont as any)?.mem_mb_used ?? 0, Math.max(1, cont?.mem_mb_lim ?? 1))} req01={norm(cont?.mem_mb_req ?? 0, Math.max(1, cont?.mem_mb_lim ?? 1))} hide={(cont?.mem_mb_lim ?? 0) <= 0} label='' />
          </div>
        </div>
      </div>
    )
  }

  if (isNamespaceSel) {
    const ns = selectedId!.slice(3)
    const nodesInNs = snapshot.nodes.filter(n => (n.ns || 'default') === ns)
    const deployments = nodesInNs.filter(n => n.kind === 'Deployment')
    const orphanPods = nodesInNs.filter(n => n.kind === 'Pod' && !n.ownerId)
    const countsByKind = new Map<string, number>()
    for (const n of nodesInNs) countsByKind.set(n.kind, (countsByKind.get(n.kind) || 0) + 1)
    return (
      <div className="hud" style={{ padding: 12 }}>
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(null)}>&larr; Cluster Overview</button></div>
        <div className="hud-title" style={{ marginBottom: 8 }}>Namespace {ns}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
            <div className="hud-title" style={{ marginBottom: 6 }}>Kinds</div>
            {[...countsByKind.entries()].map(([k, v]) => (
              <div key={k} style={{ fontSize: 12, borderBottom: '1px solid var(--grid)', padding: '4px 0' }}>{k}: {v}</div>
            ))}
          </div>
          <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
            <div className="hud-title" style={{ marginBottom: 6 }}>Deployments</div>
            {deployments.length === 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>None</div>}
            {deployments.map(d => (
              <div key={d.id} className="item-box" onClick={() => onFocus?.(d.id)}>
                <div style={{ fontSize: 12 }}>{d.name}</div>
              </div>
            ))}
          </div>
          <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
            <div className="hud-title" style={{ marginBottom: 6 }}>Orphan Pods</div>
            {orphanPods.length === 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>None</div>}
            {orphanPods.map(p => (
              <div key={p.id} className="item-box" onClick={() => onFocus?.(p.id)}>
                <div style={{ fontSize: 12 }}>{p.name}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (node) return (
    <div className="hud" style={{ padding: 12 }}>
      {node.kind === 'Deployment' ? (
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(`ns:${node.ns || 'default'}`)}>&larr; Namespace</button></div>
      ) : node.ownerId ? (
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(node.ownerId!)}>&larr; Parent</button></div>
      ) : node.kind === 'Pod' ? (
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(`ns:${node.ns || 'default'}`)}>&larr; Namespace</button></div>
      ) : (
        <div style={{ marginBottom: 8 }}><button className="chip-back" onClick={() => onFocus?.(null)}>&larr; Cluster Overview</button></div>
      )}
      <div className="hud-title" style={{ marginBottom: 8 }}>
        {node.kind} {node.name}
        {typeof node.phase === 'string' && node.phase.trim() !== '' && (
          <span style={{ fontSize: 12, marginLeft: 6, color: 'var(--accent-2)' }}>({node.phase})</span>
        )}
      </div>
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
        {node.kind === 'Deployment' ? (
          <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }}>
            <div className="hud-title" style={{ marginBottom: 6 }}>Pods</div>
            {children.length === 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>None</div>}
            {children.map(c => (
              <div key={c.id} className="item-box" onClick={() => onFocus?.(c.id)}>
                <div style={{ fontSize: 12 }}>{c.name}</div>
              </div>
            ))}
          </div>
        ) : null}
        {node.kind === 'Pod' ? (
        <div className="hud-grid" style={{ padding: 8, border: '1px solid var(--accent)' }} >
          <div className="hud-title" style={{ marginBottom: 6 }}>Containers</div>
          {!node.containers || node.containers.length === 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>None</div>}
            {node.containers?.map(c => {
              return (
                <div key={c.name} className="item-box" onClick={() => onFocus?.(`${node.id}/c/${c.name}`)}>
                  <div style={{ fontSize: 12 }}>{c.name}</div>
                </div>
              )
            })}
          </div>
        ) : null}
      </div>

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
            <div key={ns} className="item-box" onClick={() => onFocus?.(`ns:${ns}`)}>
              <div style={{ fontSize: 12 }}>{ns}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}


