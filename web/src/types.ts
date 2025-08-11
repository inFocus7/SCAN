export type NodeRecord = {
  id: string
  kind: string
  ns?: string
  name?: string
  ownerId?: string
  phase?: string
  containers?: { name: string; image?: string; cpu_m_req?: number; cpu_m_lim?: number; mem_mb_req?: number; mem_mb_lim?: number }[]
  metrics?: { cpu_m?: number; mem_mb?: number }
}

export type EdgeRecord = {
  from: string
  to: string
  rel: string
}

export type Snapshot = {
  seq: number
  takenAt: string
  nodes: NodeRecord[]
  edges: EdgeRecord[]
}

export type StreamOp = {
  op: 'upsert' | 'delete'
  id?: string
  // style or other fields may appear later
}

export type StreamMsg = {
  seq: number
  ops: StreamOp[]
}


