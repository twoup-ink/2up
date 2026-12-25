import { createHmac } from "node:crypto"

import { config } from "./config.ts"
import { db, ensureDevice } from "./db.ts"

/* ── restrictions that survive clearing the browser ────────────────
   A restricted device also puts a hold on the address it was last seen from, so a fresh browser
   profile from the same place cannot walk straight back in. The address is kept only as a keyed
   hash, only while the restriction runs (three days at most), and it stops only devices that first
   appeared after the hold began: people who were already here from the same network are untouched. */

db.exec(`
CREATE TABLE IF NOT EXISTS ip_hold (
  hash TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  since INTEGER NOT NULL,
  until INTEGER NOT NULL
);
`)

const HOLD_MAX_MS = 3 * 86_400_000
const ipHash = (ip: string) => createHmac("sha256", config.secret).update("ip-hold:" + ip).digest("base64url").slice(0, 22)
/** Where each device was last seen. Memory only; nothing is written unless that device gets restricted. */
const lastSeen = new Map<string, { hash: string; at: number }>()

export function noteAddress(did: string, ip: string) {
  if (ip) lastSeen.set(did, { hash: ipHash(ip), at: Date.now() })
}

/** Restricts a device until the given time, and holds its last address for the same period. */
export function restrict(did: string, until: number, extendOnly = false) {
  const t = Date.now()
  ensureDevice(did)
  db.prepare(`UPDATE device SET restricted_until = ${extendOnly ? "MAX(restricted_until, ?)" : "?"} WHERE id = ?`).run(until, did)
  const seen = lastSeen.get(did)
  if (seen) db.prepare("INSERT INTO ip_hold (hash, device, since, until) VALUES (?, ?, ?, ?) ON CONFLICT(hash) DO UPDATE SET until = MAX(until, excluded.until)").run(seen.hash, did, t, Math.min(until, t + HOLD_MAX_MS))
}

export function unrestrict(did: string): boolean {
  db.prepare("DELETE FROM ip_hold WHERE device = ?").run(did)
  return Number(db.prepare("UPDATE device SET restricted_until = 0 WHERE id = ?").run(did).changes) > 0
}

/** True for a device that first appeared from a held address after the hold began. */
export function heldNewcomer(did: string, ip: string): boolean {
  if (!ip) return false
  const hold = db.prepare("SELECT device, since FROM ip_hold WHERE hash = ? AND until > ?").get(ipHash(ip), Date.now()) as { device: string; since: number } | undefined
  if (!hold || hold.device === did) return false
  const dev = db.prepare("SELECT created_at FROM device WHERE id = ?").get(did) as { created_at: number } | undefined
  return !dev || dev.created_at >= hold.since
}

export function pruneHolds(t = Date.now()) {
  db.prepare("DELETE FROM ip_hold WHERE until < ?").run(t)
  for (const [did, s] of lastSeen) if (t - s.at > 86_400_000) lastSeen.delete(did)
}

const quickExits = new Map<string, number[]>()

/** Leaving or skipping within seconds, again and again, pauses new chats for a few minutes. */
export function noteQuickExit(did: string, t = Date.now()) {
  const list = (quickExits.get(did) ?? []).filter((x) => t - x < config.abuse.quickExitWindowMs)
  list.push(t)
  quickExits.set(did, list)
  if (list.length >= config.abuse.quickExitsToFlag) {
    ensureDevice(did)
    db.prepare("UPDATE device SET flagged_until = ? WHERE id = ?").run(t + config.abuse.flagCooldownMs, did)
    quickExits.set(did, [])
  }
}

/** Forgets quick-exit history that can no longer count. */
export function pruneQuickExits(t = Date.now()) {
  for (const [did, list] of quickExits) if (!list.some((x) => t - x < config.abuse.quickExitWindowMs)) quickExits.delete(did)
}

export interface NewReport {
  caseId: string
  roomId: string
  reporter: string
  reported: string
  category: string
  note: string
  messages: { seq: number; from: "reporter" | "reported"; text: string; at: number }[]
}

db.exec(`
CREATE TABLE IF NOT EXISTS report_action (
  case_id TEXT NOT NULL,
  action TEXT NOT NULL,
  at INTEGER NOT NULL
);
`)

export function recordReport(r: NewReport) {
  const t = Date.now()
  db.prepare(
    "INSERT INTO report (case_id, room_id, reporter, reported, category, note, messages, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'received', ?, ?)",
  ).run(r.caseId, r.roomId, r.reporter, r.reported, r.category, r.note, JSON.stringify(r.messages), t, t)
  if (!r.reported) return
  ensureDevice(r.reported)
  db.prepare("UPDATE device SET reports_against = reports_against + 1 WHERE id = ?").run(r.reported)
  // Distinct reporters in the last day trigger an automatic pause until a person reviews it.
  const distinct = db
    .prepare("SELECT COUNT(DISTINCT reporter) AS n FROM report WHERE reported = ? AND created_at > ?")
    .get(r.reported, t - 86_400_000) as { n: number }
  const severe = r.category === "minor" || r.category === "exploitation" || r.category === "threat"
  if (distinct.n >= config.abuse.reportsToRestrict || (severe && distinct.n >= 2)) {
    restrict(r.reported, t + config.abuse.restrictMs, true)
  }
}

const STATES = ["received", "in_review", "actioned", "closed"]

/** What the person holding the case number may see: the category, where it stands and what was done. */
export function caseView(caseId: string) {
  const r = db.prepare("SELECT category, status, appeal, created_at FROM report WHERE case_id = ?").get(caseId) as
    | { category: string; status: string; appeal: string; created_at: number }
    | undefined
  if (!r) return null
  const actions = db.prepare("SELECT action, at FROM report_action WHERE case_id = ? ORDER BY at").all(caseId) as { action: string; at: number }[]
  return {
    category: r.category,
    state: STATES.includes(r.status) ? r.status : "received",
    createdAt: r.created_at,
    actions: actions.map((a) => ({ action: a.action, at: a.at })),
    appeals: r.appeal ? [{ at: r.created_at }] : [],
  }
}

/** One appeal per case, only after the case has been looked at. */
export function appealReport(caseId: string, text: string): boolean {
  const res = db.prepare("UPDATE report SET appeal = ?, status = CASE WHEN status = 'closed' OR status = 'actioned' THEN 'in_review' ELSE status END, updated_at = ? WHERE case_id = ? AND appeal = '' AND status != 'received'").run(text.slice(0, 1000), Date.now(), caseId)
  return Number(res.changes) > 0
}
