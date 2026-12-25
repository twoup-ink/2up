import type { WebSocket } from "ws"

import type { Ticket } from "./auth.ts"

/** A client frame: `{v:1, type, requestId?, payload?}`. Frames without a requestId are fire-and-forget. */
export interface Req {
  v?: number
  type: string
  requestId?: string
  payload?: unknown
}

export class AppError extends Error {
  code: string
  extra?: Record<string, unknown>
  status: number
  constructor(code: string, extra?: Record<string, unknown>, status = 400) {
    super(code)
    this.code = code
    this.extra = extra
    this.status = status
  }
}

/** One WebSocket, one session, one purpose (search or room). Requests get `{replyTo, ok, result|error}`; events are flat `{type, ...}`. */
export class Conn {
  ws: WebSocket
  t: Ticket
  alive = true
  constructor(ws: WebSocket, t: Ticket) {
    this.ws = ws
    this.t = t
  }
  get sid() {
    return this.t.sid
  }
  get did() {
    return this.t.did
  }
  private out(frame: object) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(frame))
  }
  event(type: string, data: Record<string, unknown> = {}) {
    this.out({ ...data, type })
  }
  reply(rid: Req["requestId"], result: unknown) {
    if (rid === undefined) return
    this.out({ replyTo: rid, ok: true, result: result ?? {} })
  }
  fail(rid: Req["requestId"], code: string, extra?: Record<string, unknown>) {
    if (rid === undefined) return
    this.out({ replyTo: rid, ok: false, error: { ...extra, code } })
  }
  close(code = 1000, reason = "") {
    try {
      this.ws.close(code, reason)
    } catch {
      /* already closed */
    }
  }
}

/** Only one live connection per session and purpose: a newer tab takes over, the older one is told. */
export class Hub {
  private bySid = new Map<string, Conn>()
  attach(c: Conn) {
    const key = `${c.t.purpose}:${c.sid}`
    const prev = this.bySid.get(key)
    if (prev && prev !== c) {
      prev.event("session.movedTab")
      prev.close(4001, "moved")
    }
    this.bySid.set(key, c)
  }
  detach(c: Conn) {
    const key = `${c.t.purpose}:${c.sid}`
    if (this.bySid.get(key) === c) this.bySid.delete(key)
  }
  online(): number {
    const sids = new Set<string>()
    for (const c of this.bySid.values()) sids.add(c.sid)
    return sids.size
  }
  has(sid: string): boolean {
    return this.bySid.has(`room:${sid}`) || this.bySid.has(`search:${sid}`)
  }
}

export const hub = new Hub()
