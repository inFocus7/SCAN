import type { Snapshot, StreamMsg } from './types'

const BACKEND = import.meta.env.VITE_BACKEND_URL || ''

export async function fetchSnapshot(): Promise<Snapshot> {
  const res = await fetch(`${BACKEND}/api/v1/snapshot`)
  if (!res.ok) throw new Error(`snapshot http ${res.status}`)
  return res.json()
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


