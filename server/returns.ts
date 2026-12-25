import { createHash } from "node:crypto"

import type { Session } from "./auth.ts"
import { config } from "./config.ts"
import { AppError } from "./conn.ts"
import { addBlock, db, isBlocked } from "./db.ts"
import type { Seat } from "./games/types.ts"
import { id } from "./util.ts"

/**
 * Meet again, built on secrets the browser makes itself. When someone votes, the browser keeps a
 * random token and sends only its SHA-256 hash. Later it proves it owns the vote by sending the raw
 * token, which the server hashes and looks up. The server never learns who anyone is: a link is two
 * hashes and the two devices that voted.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS meet_vote (
  room_id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  did TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, seat, kind)
);
CREATE TABLE IF NOT EXISTS meet_link (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  hash_a TEXT NOT NULL,
  hash_b TEXT NOT NULL,
  did_a TEXT NOT NULL,
  did_b TEXT NOT NULL,
  room_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_joint_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  converted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS meet_link_a ON meet_link (hash_a);
CREATE INDEX IF NOT EXISTS meet_link_b ON meet_link (hash_b);
CREATE TABLE IF NOT EXISTS meet_invite (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL,
  from_side INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  mode TEXT NOT NULL DEFAULT 'live',
  window_start INTEGER,
  room_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`)

const HASH_RE = /^[A-Za-z0-9_-]{43}$/
const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/
const ONLINE_MS = 45_000
const INVITE_COOLDOWN_MS = 10 * 60_000

interface LinkRow {
  id: string
  kind: "pass" | "contact"
  hash_a: string
  hash_b: string
  did_a: string
  did_b: string
  room_id: string
  expires_at: number
  last_joint_at: number | null
  revoked: number
  converted: number
}

/** Who looked at their contacts recently, by token hash. Kept in memory only. */
const seen = new Map<string, { at: number; presenceOn: boolean }>()

/** Drops presence marks older than the online window, and meet-again rows nobody can use any more. */
export function pruneReturns(t = Date.now()) {
  for (const [h, s] of seen) if (t - s.at > ONLINE_MS) seen.delete(h)
  const day = 86_400_000
  db.prepare("DELETE FROM meet_vote WHERE created_at < ?").run(t - day)
  db.prepare("DELETE FROM meet_invite WHERE created_at < ?").run(t - 7 * day)
  db.prepare("DELETE FROM meet_link WHERE expires_at < ? OR (revoked = 1 AND created_at < ?)").run(t - 30 * day, t - 30 * day)
}

export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("base64url")

/** The room facts a vote needs, without importing the room module. */
export interface VoteRoom {
  id: string
  kind: "random" | "return"
  passId: string | null
  seats: [{ did: string }, { did: string }]
}

/** One side's vote. When both sides of the same room vote the same kind, a link is made. */
export function recordVote(room: VoteRoom, seat: Seat, kind: "pass" | "contact", tokenHash: unknown) {
  if (typeof tokenHash !== "string" || !HASH_RE.test(tokenHash)) throw new AppError("BAD_REQUEST")
  const t = Date.now()
  db.prepare("INSERT OR REPLACE INTO meet_vote (room_id, seat, kind, token_hash, did, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(room.id, seat, kind, tokenHash, room.seats[seat].did, t)
  const votes = db.prepare("SELECT seat, token_hash, did FROM meet_vote WHERE room_id = ? AND kind = ? AND created_at > ?").all(room.id, kind, t - config.timing.voteWaitMs) as {
    seat: number
    token_hash: string
    did: string
  }[]
  const a = votes.find((v) => v.seat === 0)
  const b = votes.find((v) => v.seat === 1)
  if (!a || !b) return
  db.prepare("DELETE FROM meet_vote WHERE room_id = ? AND kind = ?").run(room.id, kind)
  db.prepare("INSERT INTO meet_link (id, kind, hash_a, hash_b, did_a, did_b, room_id, expires_at, last_joint_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id(),
    kind,
    a.token_hash,
    b.token_hash,
    a.did,
    b.did,
    room.id,
    kind === "pass" ? t + config.timing.returnPassDays * 86_400_000 : t + 365 * 86_400_000,
    t,
    t,
  )
  // Saving each other as contacts replaces the pass that brought them back.
  if (kind === "contact" && room.passId) db.prepare("UPDATE meet_link SET converted = 1 WHERE id = ?").run(room.passId)
}

/** A meet-again chat that turned into a real conversation keeps the pass alive for another week. */
export function linkQualified(linkId: string) {
  const t = Date.now()
  db.prepare("UPDATE meet_link SET last_joint_at = ?, expires_at = MAX(expires_at, ?) WHERE id = ? AND kind = 'pass' AND revoked = 0").run(t, t + config.timing.returnPassDays * 86_400_000, linkId)
}

function byToken(token: unknown): { link: LinkRow; side: Seat; hash: string } | null {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null
  const hash = hashToken(token)
  const link = db.prepare("SELECT * FROM meet_link WHERE (hash_a = ? OR hash_b = ?) ORDER BY created_at DESC LIMIT 1").get(hash, hash) as LinkRow | undefined
  if (!link) return null
  return { link, side: link.hash_a === hash ? 0 : 1, hash }
}

/** A block made anywhere (in a chat, a report, or Contacts) also closes the way back. */
const usable = (l: LinkRow) => !l.revoked && !l.converted && l.expires_at > Date.now() && !isBlocked(l.did_a, l.did_b)
const partnerHash = (l: LinkRow, side: Seat) => (side === 0 ? l.hash_b : l.hash_a)

interface InviteRow {
  id: string
  from_side: number
  state: string
  mode: string
  window_start: number | null
  room_id: string | null
  created_at: number
  expires_at: number
}

function invitations(linkId: string, side: Seat) {
  const t = Date.now()
  const rows = db.prepare("SELECT * FROM meet_invite WHERE link_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 5").all(linkId, t - 3 * 86_400_000) as unknown as InviteRow[]
  return rows
    .map((r) => {
      const window = r.mode === "window"
      const over = window ? (r.state === "pending" || r.state === "agreed") && r.expires_at < t : r.state === "pending" ? r.expires_at < t : r.created_at < t - 86_400_000
      return { ...r, state: over ? "expired" : r.state }
    })
    .filter((r) => r.state !== "expired" && r.state !== "declined")
    .map((r) => ({
      inviteId: r.id,
      fromMe: r.from_side === side,
      state: r.state,
      mode: r.mode,
      windowStart: r.window_start ?? undefined,
      roomId: r.state === "accepted" ? (r.room_id ?? undefined) : undefined,
    }))
}

/** The contacts page asks about every local item at once; answers point back by index. */
export function inbox(itemsRaw: unknown, present: unknown) {
  if (!Array.isArray(itemsRaw)) throw new AppError("BAD_REQUEST")
  const t = Date.now()
  const items: Record<string, unknown>[] = []
  itemsRaw.slice(0, 50).forEach((raw, i) => {
    const it = (raw ?? {}) as { token?: unknown; presenceOn?: unknown }
    const found = byToken(it.token)
    if (!found) return void items.push({ i, kind: "none" })
    const { link, side, hash } = found
    if (present === true) seen.set(hash, { at: t, presenceOn: it.presenceOn === true })
    if (link.converted && link.kind === "pass") return void items.push({ i, kind: "pass", state: "converted" })
    if (!usable(link)) return void items.push({ i, kind: "none" })
    const partner = seen.get(partnerHash(link, side))
    const partnerOnline = Boolean(partner && t - partner.at < ONLINE_MS && (link.kind === "pass" || partner.presenceOn))
    items.push({
      i,
      kind: link.kind,
      expiresAt: link.expires_at,
      lastJointChatAt: link.last_joint_at ?? undefined,
      partnerOnline,
      invitations: invitations(link.id, side),
    })
  })
  return { items }
}

function need(token: unknown) {
  const f = byToken(token)
  if (!f || !usable(f.link)) throw new AppError("UNAVAILABLE")
  return f
}

export function invite(s: Session, token: unknown, mode: unknown, windowStart?: unknown) {
  const { link, side } = need(token)
  const t = Date.now()
  const last = db.prepare("SELECT created_at FROM meet_invite WHERE link_id = ? AND from_side = ? ORDER BY created_at DESC LIMIT 1").get(link.id, side) as { created_at: number } | undefined
  if (last && t - last.created_at < INVITE_COOLDOWN_MS) throw new AppError("RATE_LIMITED", { retryAfter: last.created_at + INVITE_COOLDOWN_MS }, 429)
  // The inviting device may have changed since the vote (new browser key): bind the room to it.
  db.prepare(`UPDATE meet_link SET ${side === 0 ? "did_a" : "did_b"} = ? WHERE id = ?`).run(s.did, link.id)
  // "window" suggests a time between 15 minutes and 2 days ahead; the answer is due before that time comes.
  let start: number | null = null
  if (mode === "window") {
    start = Math.round(Number(windowStart))
    if (!Number.isFinite(start) || start < t + 15 * 60_000 || start > t + 48 * 3600_000) throw new AppError("BAD_TIME")
  }
  db.prepare("INSERT INTO meet_invite (id, link_id, from_side, mode, window_start, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    id(),
    link.id,
    side,
    start ? "window" : "live",
    start,
    t,
    start ?? t + config.timing.returnInviteMs,
  )
  return {}
}

/** Opens a meet-again room for two devices; supplied by the realtime layer. */
export type OpenReturnRoom = (linkId: string, seats: [{ sid: string; did: string }, { sid: string; did: string }]) => string

export function respond(s: Session, token: unknown, inviteId: unknown, accept: unknown, open: OpenReturnRoom, busy: (did: string) => boolean) {
  const { link, side } = need(token)
  const inv = typeof inviteId === "string" ? (db.prepare("SELECT * FROM meet_invite WHERE id = ? AND link_id = ?").get(inviteId, link.id) as unknown as InviteRow | undefined) : undefined
  if (!inv || inv.from_side === side || inv.state !== "pending" || inv.expires_at < Date.now()) throw new AppError("UNAVAILABLE")
  if (accept !== true) {
    db.prepare("UPDATE meet_invite SET state = 'declined' WHERE id = ?").run(inv.id)
    return {}
  }
  // A suggested time is only agreed now; either side invites live when it comes round.
  if (inv.mode === "window") {
    db.prepare("UPDATE meet_invite SET state = 'agreed', expires_at = ? WHERE id = ?").run((inv.window_start ?? Date.now()) + 3600_000, inv.id)
    return {}
  }
  const inviterDid = inv.from_side === 0 ? link.did_a : link.did_b
  if (busy(inviterDid) || busy(s.did)) throw new AppError("BUSY", undefined, 409)
  db.prepare(`UPDATE meet_link SET ${side === 0 ? "did_a" : "did_b"} = ? WHERE id = ?`).run(s.did, link.id)
  const seats: [{ sid: string; did: string }, { sid: string; did: string }] = [
    { sid: "", did: "" },
    { sid: "", did: "" },
  ]
  seats[side] = { sid: s.sid, did: s.did }
  seats[inv.from_side as Seat] = { sid: "", did: inviterDid }
  const roomId = open(link.id, seats)
  db.prepare("UPDATE meet_invite SET state = 'accepted', room_id = ? WHERE id = ?").run(roomId, inv.id)
  return { roomId }
}

export function revoke(token: unknown, block: unknown) {
  const f = byToken(token)
  if (!f) return {}
  db.prepare("UPDATE meet_link SET revoked = 1 WHERE id = ?").run(f.link.id)
  if (block === true) addBlock(f.link.did_a, f.link.did_b)
  return {}
}

export function linkDevices(linkId: string): [string, string] | null {
  const l = db.prepare("SELECT did_a, did_b FROM meet_link WHERE id = ?").get(linkId) as { did_a: string; did_b: string } | undefined
  return l ? [l.did_a, l.did_b] : null
}
