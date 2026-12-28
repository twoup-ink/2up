import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import type { IncomingMessage } from "node:http"
import { join as joinPath } from "node:path"

import { WebSocketServer, type WebSocket } from "ws"

import { deviceState, issueTicket, readTicket, type Session, type Ticket } from "./auth.ts"
import { config, type Region } from "./config.ts"
import { LANGS, TOPICS } from "./catalog.ts"
import { AppError, Conn, hub, type Req } from "./conn.ts"
import { isBlocked } from "./db.ts"
import { clientIp } from "./net.ts"
import type { Seat } from "./games/types.ts"
import { REGISTRY } from "./games/index.ts"
import { Room, type SeatInfo, takePassedPrompt } from "./room.ts"
import { id } from "./util.ts"

/* ── room registry ─────────────────────────────────────────────── */

export const rooms = new Map<string, Room>()
const activeBySid = new Map<string, string>()
const activeByDid = new Map<string, string>()
/** Ended rooms stay reachable briefly for rating, pass-it-on and a late meet-again vote. */
const recent = new Map<string, Room>()

export function activeRoomFor(sid: string, did: string): Room | null {
  const rid = activeBySid.get(sid) ?? activeByDid.get(did)
  const r = rid ? rooms.get(rid) : null
  return r && !r.ended ? r : null
}

export function findRoom(roomId: string): Room | null {
  return rooms.get(roomId) ?? recent.get(roomId) ?? null
}

function onRoomEnd(r: Room) {
  rooms.delete(r.id)
  for (const s of r.seats) {
    if (activeBySid.get(s.sid) === r.id) activeBySid.delete(s.sid)
    if (activeByDid.get(s.did) === r.id) activeByDid.delete(s.did)
  }
  recent.set(r.id, r)
  setTimeout(() => recent.delete(r.id), config.timing.receiptMs).unref()
}

function register(room: Room): Room {
  rooms.set(room.id, room)
  for (const s of room.seats) {
    if (s.sid) activeBySid.set(s.sid, room.id)
    activeByDid.set(s.did, room.id)
  }
  return room
}

export function createRoom(a: SeatInfo, b: SeatInfo, intent: Room["intent"], passId?: string): Room {
  return register(new Room(a, b, intent, { passId, passedPrompt: passId ? null : takePassedPrompt(), onEnd: onRoomEnd }))
}

/* ── open chats survive a restart ──────────────────────────────── */

const ROOMS_FILE = joinPath(config.dataDir, "rooms.json")
/** A saved chat is only worth restoring while the two browsers are still trying to reconnect. */
const RESTORE_WITHIN_MS = 90_000

/** Writes the open chats to disk. Called on shutdown and every few seconds, so a crash loses little. */
export function saveRooms() {
  const open = [...rooms.values()].filter((r) => !r.ended)
  try {
    if (!open.length) return void rmSync(ROOMS_FILE, { force: true })
    writeFileSync(ROOMS_FILE + ".tmp", JSON.stringify({ at: Date.now(), rooms: open.map((r) => r.dump()) }), { mode: 0o600 })
    renameSync(ROOMS_FILE + ".tmp", ROOMS_FILE)
  } catch (e) {
    console.error("could not save open chats:", (e as Error).message)
  }
}

/** Brings back the chats that were open when the engine last stopped. The file is used once. */
export function restoreRooms(): number {
  if (!existsSync(ROOMS_FILE)) return 0
  let n = 0
  try {
    const saved = JSON.parse(readFileSync(ROOMS_FILE, "utf8")) as { at: number; rooms: Record<string, any>[] }
    if (Date.now() - saved.at < RESTORE_WITHIN_MS)
      for (const d of saved.rooms) {
        register(Room.restore(d, onRoomEnd))
        n++
      }
  } catch (e) {
    console.error("could not restore open chats:", (e as Error).message)
  }
  rmSync(ROOMS_FILE, { force: true })
  return n
}

/* ── matcher ───────────────────────────────────────────────────── */

type Intent = "talk" | "play" | "practice"
interface Entry {
  conn: Conn
  info: SeatInfo
  intent: Intent
  region: Region
  arrival: number
  reserved: string | null
}
interface Reservation {
  id: string
  a: Entry
  b: Entry
  acks: Set<string>
  until: number
}

const queue = new Map<string, Entry>()
const reservations = new Map<string, Reservation>()
let lastSweep = Date.now()

const TOPIC_IDS = new Set(TOPICS.flatMap((g) => g.items.map((i) => i.id)))
const LANG_IDS = new Set<string>(LANGS)
const GAME_IDS = new Set(Object.keys(REGISTRY))

function list(v: unknown, allowed: Set<string>, max: number): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && allowed.has(x)))].slice(0, max) : []
}

function regionsMeet(a: Region, b: Region) {
  return a === b || a === "global" || b === "global"
}

const accepts = (a: Entry, b: Entry) => !a.info.seeks || a.info.seeks === "any" || a.info.seeks === b.info.gender
/** A gender choice comes first, but only for so long: after the window the person takes anyone rather than wait forever. */
const open = (a: Entry, b: Entry, t: number) => accepts(a, b) || t - a.arrival >= config.limits.genderWindowMs

function compatible(x: Entry, y: Entry, t: number): number {
  if (x.conn.did === y.conn.did) return -1
  if (isBlocked(x.conn.did, y.conn.did)) return -1
  // Each person must be someone the other asked to chat with, until that person has waited out their own window.
  if (!open(x, y, t) || !open(y, x, t)) return -1
  // Someone who fits what was asked for always beats someone who only fits because the window ran out.
  const asked = accepts(x, y) && accepts(y, x) ? 20 : 0
  if (x.intent === "practice" || y.intent === "practice") {
    if (x.intent !== y.intent) return -1
    return x.info.wants === y.info.speaks && y.info.wants === x.info.speaks ? 10 + asked : -1
  }
  if (!regionsMeet(x.region, y.region)) return -1
  const shared = x.info.topics.filter((tp) => y.info.topics.includes(tp)).length
  const lang = x.info.lang === y.info.lang ? 1 : 0
  const sameIntent = x.intent === y.intent ? 1 : 0
  const waited = Math.min(t - x.arrival, t - y.arrival)
  const wide = waited >= config.timing.topicWindowMs
  // Players look for another player first, and for one who picked the same game before that.
  if (x.intent === "play" && y.intent === "play") {
    const games = (x.info.games ?? []).filter((g) => (y.info.games ?? []).includes(g)).length
    return 6 + games * 3 + lang * 2 + asked
  }
  if (!wide && (x.intent === "play" || y.intent === "play")) return -1
  const wantsTopic = x.info.topics.length > 0 || y.info.topics.length > 0
  if (!wide && wantsTopic && shared === 0) return -1
  return shared * 3 + lang * 2 + sameIntent + asked
}

export function sweep(t = Date.now()) {
  lastSweep = t
  // Expire reservations nobody confirmed: whoever confirmed goes back to waiting, whoever didn't is dropped.
  for (const r of reservations.values()) {
    if (r.until > t) continue
    reservations.delete(r.id)
    for (const e of [r.a, r.b]) {
      if (r.acks.has(e.conn.sid)) {
        e.reserved = null
        e.conn.event("reservation.expired")
      } else queue.delete(e.conn.sid)
    }
  }
  const waiting = [...queue.values()].filter((e) => !e.reserved).sort((a, b) => a.arrival - b.arrival)
  const used = new Set<string>()
  // Players are paired with each other first, so someone who has waited long in Talk never takes a player another player is waiting for.
  for (const playersOnly of [true, false]) for (const x of waiting) {
    if (used.has(x.conn.sid) || (playersOnly && x.intent !== "play")) continue
    let best: Entry | null = null
    let bestScore = -1
    for (const y of waiting) {
      if (y === x || used.has(y.conn.sid) || (playersOnly && y.intent !== "play")) continue
      const s = compatible(x, y, t)
      if (s > bestScore) {
        bestScore = s
        best = y
      }
    }
    if (best && bestScore >= 0) {
      used.add(x.conn.sid)
      used.add(best.conn.sid)
      reserve(x, best, t)
    }
  }
}

function reserve(a: Entry, b: Entry, t: number) {
  const r: Reservation = { id: id(), a, b, acks: new Set(), until: t + config.timing.reservationMs }
  a.reserved = r.id
  b.reserved = r.id
  reservations.set(r.id, r)
  for (const e of [a, b]) e.conn.event("reserved", { reservationId: r.id })
}

function ack(c: Conn, reservationId: unknown) {
  const r = typeof reservationId === "string" ? reservations.get(reservationId) : undefined
  if (!r || (r.a.conn !== c && r.b.conn !== c)) throw new AppError("RESERVATION_EXPIRED")
  r.acks.add(c.sid)
  if (r.acks.size < 2) return {}
  reservations.delete(r.id)
  queue.delete(r.a.conn.sid)
  queue.delete(r.b.conn.sid)
  const intent: Room["intent"] = r.a.intent === "practice" ? "practice" : r.a.intent === "play" && r.b.intent === "play" ? "play" : "talk"
  const room = createRoom(r.a.info, r.b.info, intent)
  for (const e of [r.a, r.b]) {
    const s: Session = { sid: e.conn.sid, did: e.conn.did, cty: e.conn.t.cty, lang: e.conn.t.lang, exp: e.conn.t.exp }
    e.conn.event("matched", { roomId: room.id, roomTicket: issueTicket(s, "room", e.region, room.id) })
  }
  return {}
}

function join(c: Conn, p: Record<string, unknown>) {
  const st = deviceState(c.did)
  if (st !== "ok") throw new AppError(st)
  const existing = activeRoomFor(c.sid, c.did)
  if (existing) throw new AppError("ALREADY_IN_ROOM", { roomId: existing.id })
  const intent: Intent = p.intent === "play" || p.intent === "practice" ? p.intent : "talk"
  const speaks = typeof p.speaks === "string" && LANG_IDS.has(p.speaks) ? p.speaks : ""
  const wants = typeof p.wants === "string" && LANG_IDS.has(p.wants) ? p.wants : ""
  if (intent === "practice" && (!speaks || !wants || speaks === wants)) throw new AppError("BAD_LANGUAGES")
  const gender = p.gender === "m" || p.gender === "f" ? p.gender : ""
  // Choosing who to chat with is open to people who said what they are themselves.
  const seeks = gender && (p.seeks === "m" || p.seeks === "f") ? p.seeks : "any"
  const prev = queue.get(c.sid)
  const info: SeatInfo = {
    sid: c.sid,
    did: c.did,
    topics: list(p.topics, TOPIC_IDS, config.limits.maxTopics),
    speaks,
    wants,
    lang: c.t.lang,
    cty: c.t.cty,
    gender,
    seeks,
    games: intent === "play" ? list(p.games, GAME_IDS, 3) : [],
  }
  queue.set(c.sid, { conn: c, info, intent, region: c.t.region, arrival: p.keepArrival && prev ? prev.arrival : Date.now(), reserved: null })
  return {}
}

function leaveQueue(c: Conn) {
  const e = queue.get(c.sid)
  if (e?.conn !== c) return
  queue.delete(c.sid)
  // If they left while held for someone, free that person right away instead of making them wait out the hold.
  const r = e.reserved ? reservations.get(e.reserved) : undefined
  if (!r) return
  reservations.delete(r.id)
  const other = r.a === e ? r.b : r.a
  if (queue.get(other.conn.sid) === other) {
    other.reserved = null
    other.conn.event("queued")
  }
}

export function queueSize() {
  return queue.size
}
export function matcherHealthy() {
  return Date.now() - lastSweep < 5_000
}

/* ── sockets ───────────────────────────────────────────────────── */

const ROOM_PATH = /^\/ws\/room\/([A-Za-z0-9_-]{6,64})$/

export function attachRealtime(server: import("node:http").Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 })

  /** Open sockets per address, so one machine cannot hold thousands of connections. */
  const perIp = new Map<string, number>()
  const refuse = (socket: import("node:stream").Duplex, status: string) => {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
    socket.destroy()
  }
  /** Browsers always send Origin on a socket; it must be this site, so no other page can open a chat as the visitor. */
  const originOk = (req: IncomingMessage) => {
    const o = req.headers.origin
    if (!o) return true
    try {
      const host = new URL(o).host
      return host === req.headers.host || host === new URL(config.publicOrigin).host
    } catch {
      return false
    }
  }

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    socket.on("error", () => socket.destroy())
    let url: URL
    try {
      url = new URL(req.url ?? "/", "http://x")
    } catch {
      return socket.destroy()
    }
    if (!originOk(req)) return refuse(socket, "403 Forbidden")
    const ip = clientIp(req)
    if ((perIp.get(ip) ?? 0) >= config.socketsPerIp) return refuse(socket, "429 Too Many Requests")
    const path = url.pathname
    const roomMatch = ROOM_PATH.exec(path)
    if (path !== "/ws/search" && !roomMatch) return socket.destroy()
    const t = readTicket(url.searchParams.get("ticket"))
    const ok = t && (path === "/ws/search" ? t.purpose === "search" : t.purpose === "room" && t.roomId === roomMatch![1])
    if (!ok) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n")
      return socket.destroy()
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1)
      ws.on("close", () => {
        const n = (perIp.get(ip) ?? 1) - 1
        if (n > 0) perIp.set(ip, n)
        else perIp.delete(ip)
      })
      ws.on("error", () => ws.terminate())
      try {
        if (t!.purpose === "search") onSearch(ws, t!)
        else onRoom(ws, t!)
      } catch (e) {
        console.error(e)
        ws.close(1011, "error")
      }
    })
  })

  function guard(c: Conn, fn: (req: Req) => unknown) {
    let budget = 30
    const refill = setInterval(() => (budget = Math.min(30, budget + 10)), 1000)
    c.ws.on("message", (data) => {
      let req: Req
      try {
        req = JSON.parse(String(data))
        if (!req || typeof req.type !== "string") throw new Error()
      } catch {
        return
      }
      if (req.type === "ping") return c.event("pong")
      if (--budget < 0) return c.fail(req.requestId, "RATE_LIMITED")
      try {
        const result = fn(req)
        c.reply(req.requestId, result)
      } catch (e) {
        if (e instanceof AppError) c.fail(req.requestId, e.code, e.extra)
        else {
          console.error(e)
          c.fail(req.requestId, "generic")
        }
      }
    })
    c.ws.on("close", () => clearInterval(refill))
  }

  function onSearch(ws: WebSocket, t: Ticket) {
    const c = new Conn(ws, t)
    hub.attach(c)
    guard(c, (req) => {
      const p = (req.payload ?? {}) as Record<string, unknown>
      if (req.type === "queue.join") return join(c, p)
      if (req.type === "queue.cancel") return leaveQueue(c), {}
      if (req.type === "match.ack") return ack(c, p.reservationId)
      throw new AppError("UNKNOWN_TYPE")
    })
    ws.on("close", () => {
      leaveQueue(c)
      hub.detach(c)
    })
  }

  function onRoom(ws: WebSocket, t: Ticket) {
    const c = new Conn(ws, t)
    const room = t.roomId ? findRoom(t.roomId) : null
    const seat: Seat | null = room ? room.seatOf(t.sid, t.did) : null
    if (!room || seat === null) return c.close(4004, "gone")
    if (room.ended) {
      c.event("room.ended", room.endedFor(seat))
      return setTimeout(() => c.close(1000, "ended"), 100)
    }
    hub.attach(c)
    if (!room.seats[seat].sid) room.seats[seat].sid = t.sid
    activeBySid.set(t.sid, room.id)
    room.attach(seat, c)
    guard(c, (req) => room.handle(seat, c, req))
    ws.on("close", () => {
      hub.detach(c)
      room.detach(seat, c)
    })
  }

  const restored = restoreRooms()
  if (restored) console.log(`restored ${restored} open chat(s) from before the restart`)
  let beat = 0
  const loop = setInterval(() => {
    sweep()
    const t = Date.now()
    for (const r of rooms.values()) r.tick(t)
    if (++beat % 10 === 0) saveRooms()
  }, 1000)

  // Transport keep-alive: the client's own {type:"ping"} frames answer liveness at the app level.
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      const w = ws as WebSocket & { _alive?: boolean }
      if (w._alive === false) {
        ws.terminate()
        continue
      }
      w._alive = false
      ws.ping()
      ws.once("pong", () => (w._alive = true))
    }
  }, 30_000)

  return {
    close() {
      clearInterval(loop)
      clearInterval(ping)
      saveRooms()
      // 1012 = service restart: clients reconnect on their own instead of showing an error.
      for (const ws of wss.clients) ws.close(1012, "restart")
      wss.close()
    },
    clients: () => wss.clients.size,
  }
}

/** Meet-again rooms are bound to the two devices; either can join with any fresh session. */
export function openReturnRoom(linkId: string, seats: [{ sid: string; did: string }, { sid: string; did: string }]): string {
  const seat = (x: { sid: string; did: string }): SeatInfo => ({ sid: x.sid, did: x.did, topics: [], speaks: "", wants: "", lang: "", cty: null })
  return createRoom(seat(seats[0]), seat(seats[1]), "talk", linkId).id
}

export function deviceBusy(did: string): boolean {
  return activeRoomFor("", did) !== null
}
