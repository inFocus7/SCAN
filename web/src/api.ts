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
  // Derive a safe string phase
  let phase: string | undefined
  const rawPhase = typeof n?.phase === 'string' ? n.phase
    : (typeof n?.status === 'string' ? n.status
      : (typeof n?.status?.phase === 'string' ? n.status.phase : undefined))
  const isTerminating = !!(n?.terminating || n?.deletionTimestamp || n?.metadata?.deletionTimestamp)
  if (isTerminating) phase = 'Terminating'
  else if (typeof rawPhase === 'string' && rawPhase.trim().length > 0) phase = rawPhase
  // Map common kube reasons to normalized tags (optional)
  if (phase && /crashloopbackoff/i.test(phase)) phase = 'CrashLoopBackOff'

  return {
    id: n.id,
    kind: n.kind,
    ns: n.ns ?? n.namespace,
    name: n.name,
    ownerId: n.ownerId ?? n.owner_id,
    phase,
    containers: Array.isArray(n.containers)
      ? n.containers.map((c: any) => ({ name: c.name ?? String(c) }))
      : undefined,
    metrics: n.metrics ?? undefined,
  }
}

// Open a resilient websocket stream with exponential backoff and jitter
// The returned function closes the current socket and disables future retries
export function openStream(onMsg: (m: StreamMsg) => void): () => void {
  const url = (BACKEND || '').replace(/^http/, 'ws') + '/api/v1/stream'
  let socket: WebSocket | null = null
  let shouldRetry = true
  let retryCount = 0
  let retryTimer: number | null = null

  const connect = () => {
    if (!shouldRetry) return
    try {
      socket = new WebSocket(url)
    } catch {
      scheduleReconnect()
      return
    }

    socket.onopen = () => {
      retryCount = 0
    }

    socket.onmessage = (ev) => {
      try { onMsg(JSON.parse(ev.data)) } catch {}
    }

    const onend = () => {
      socket = null
      if (shouldRetry) scheduleReconnect()
    }

    socket.onerror = onend
    socket.onclose = onend
  }

  const scheduleReconnect = () => {
    if (!shouldRetry) return
    if (retryTimer !== null) return
    const base = Math.min(30000, 1000 * Math.pow(2, retryCount))
    const jitter = Math.random() * 300
    const delay = Math.max(500, base + jitter)
    retryCount += 1
    retryTimer = window.setTimeout(() => {
      retryTimer = null
      connect()
    }, delay) as unknown as number
  }

  connect()

  return () => {
    shouldRetry = false
    if (retryTimer !== null) {
      clearTimeout(retryTimer as unknown as number)
      retryTimer = null
    }
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close()
    }
    socket = null
  }
}

export async function fetchHealth(): Promise<string> {
  const res = await fetch(`${BACKEND}/healthz`)
  return res.ok ? res.text() : `${res.status}`
}

// Stream container logs over WebSocket. Returns a close function to stop streaming.
export function openContainerLogs(args: { ns: string; pod: string; container: string; onChunk: (text: string) => void; onStatus?: (s: 'connecting' | 'online' | 'offline') => void }): () => void {
  const { ns, pod, container, onChunk, onStatus } = args
  const urlBase = (BACKEND || '').replace(/^http/, 'ws')
  const qs = `ns=${encodeURIComponent(ns)}&pod=${encodeURIComponent(pod)}&container=${encodeURIComponent(container)}`
  const url = `${urlBase}/api/v1/logs?${qs}`
  let socket: WebSocket | null = null
  onStatus?.('connecting')
  try {
    socket = new WebSocket(url)
  } catch {
    onStatus?.('offline')
    return () => {}
  }
  socket.onopen = () => onStatus?.('online')
  socket.onmessage = (ev: MessageEvent) => {
    const data = typeof ev.data === 'string' ? ev.data : ''
    if (!data) return
    onChunk(data)
  }
  const end = () => { onStatus?.('offline') }
  socket.onerror = end
  socket.onclose = end
  return () => { try { socket?.close() } catch {} socket = null }
}


