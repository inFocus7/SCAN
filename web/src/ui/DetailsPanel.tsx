import type { Snapshot, NodeRecord } from '../types'

function StatBar({ label, value01 }: { label: string; value01: number }) {
  const v = Math.max(0, Math.min(1, value01))
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 10, opacity: 0.8, marginBottom: 2 }}>{label}</div>
      <div className="hud-grid" style={{ height: 8, border: '1px solid var(--accent)', position: 'relative' }}>
        <div style={{ position: 'absolute', inset: 0, width: `${v * 100}%`, background: 'var(--accent)' }} />
      </div>
    </div>
  )
}

export default function DetailsPanel({ snapshot, selectedId }: { snapshot: Snapshot | null; selectedId: string | null }) {
  if (!snapshot) return null
  const node = selectedId ? snapshot.nodes.find(n => n.id === selectedId) : undefined

  const children: NodeRecord[] = node ? snapshot.nodes.filter(n => n.ownerId === node.id) : []
  const cpu = node?.metrics?.cpu_m ?? 0
  const mem = node?.metrics?.mem_mb ?? 0

  if (node) return (
    <div className="hud" style={{ padding: 12 }}>
      <div className="hud-title" style={{ marginBottom: 8 }}>{node.kind} {node.ns ? node.ns + '/' : ''}{node.name}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <StatBar label={`CPU (m)`} value01={Math.tanh(cpu / 1000)} />
          <StatBar label={`Mem (MB)`} value01={Math.tanh(mem / 2048)} />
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
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {node.containers.map(c => (
              <span key={c.name} className="btn" style={{ fontSize: 10 }}>{c.name}</span>
            ))}
          </div>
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


