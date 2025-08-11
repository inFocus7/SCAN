import type { Snapshot, StreamMsg, NodeRecord } from './types'

const BACKEND = import.meta.env.VITE_BACKEND_URL || ''

export async function fetchSnapshot(): Promise<Snapshot> {
  const res = await fetch(`${BACKEND}/api/v1/snapshot`)
  if (!res.ok) throw new Error(`snapshot http ${res.status}`)
  const raw = await res.json()
  // Normalize keys from backend (owner_id -> ownerId)
  if (Array.isArray(raw?.nodes)) {
    raw.nodes = raw.nodes.map((n: any) => normalizeNode(n))
  }
  return raw
}

export function normalizeNode(n: any): NodeRecord {
  return {
    id: n.id,
    kind: n.kind,
    ns: n.ns ?? n.namespace,
    name: n.name,
    ownerId: n.ownerId ?? n.owner_id,
    containers: Array.isArray(n.containers)
      ? n.containers.map((c: any) => ({ name: c.name ?? String(c) }))
      : undefined,
    metrics: n.metrics ?? undefined,
  }
}

export function openStream(onMsg: (m: StreamMsg) => void): () => void {
  const url = (BACKEND || '').replace(/^http/, 'ws') + '/api/v1/stream'
  const ws = new WebSocket(url)
  ws.onmessage = (ev) => {
    try { onMsg(JSON.parse(ev.data)) } catch {}
  }
  return () => ws.close()
}

export async function fetchHealth(): Promise<string> {
  const res = await fetch(`${BACKEND}/healthz`)
  return res.ok ? res.text() : `${res.status}`
}


