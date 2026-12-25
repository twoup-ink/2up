#!/usr/bin/env node
// Load test: N simulated people enter, get matched in pairs, chat for a while, and leave.
// Runs against a throwaway engine started here with the same memory cap as the live service.
//   node tools/load.mjs 200 600 1000
import { spawn, execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomBytes } from "node:crypto"
import WebSocket from "ws"

const PORT = 3797
const BASE = `http://127.0.0.1:${PORT}`
const CHAT_MS = 20_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0)

class Sock {
  constructor(url, ip) {
    this.handlers = new Map()
    this.pending = new Map()
    this.n = 0
    this.ws = new WebSocket(url, { headers: { origin: BASE, "x-real-ip": ip } })
    this.ws.on("message", (d) => {
      const m = JSON.parse(String(d))
      if (m.replyTo !== undefined) return this.pending.get(m.replyTo)?.(m)
      this.handlers.get(m.type)?.(m)
    })
    this.ready = new Promise((res, rej) => (this.ws.once("open", res), this.ws.once("error", rej), this.ws.once("unexpected-response", (_q, r) => rej(new Error("upgrade " + r.statusCode)))))
  }
  on(type, fn) { this.handlers.set(type, fn) }
  once(type, ms = 60_000) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout " + type)), ms); this.on(type, (m) => (clearTimeout(t), res(m))) }) }
  req(type, payload = {}) { const requestId = `r${++this.n}`; this.ws.send(JSON.stringify({ v: 1, type, requestId, payload })); return new Promise((res) => this.pending.set(requestId, res)) }
  close() { try { this.ws.close() } catch {} }
}

async function person(i, stats) {
  const ip = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`
  const jar = new Map()
  const api = async (path, body) => {
    const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }, body: JSON.stringify(body) })
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const n = kv.indexOf("="); jar.set(kv.slice(0, n), kv.slice(n + 1)) }
    const j = await r.json()
    if (!j.ok) throw new Error(`${path} ${j.error?.code}`)
    return j
  }
  try {
    await api("/v1/session", { declared: true, bk: randomBytes(24).toString("base64url"), idem: randomBytes(6).toString("hex"), turnstile: null, shareCountry: false, lang: "en" })
    const t = await api("/v1/ws-ticket", { purpose: "search", region: "global" })
    const s = new Sock(`ws://127.0.0.1:${PORT}/ws/search?ticket=${encodeURIComponent(t.ticket)}`, ip)
    await s.ready
    const t0 = Date.now()
    const reserved = s.once("reserved"), matched = s.once("matched")
    const j = await s.req("queue.join", { topics: ["gaming"], intent: "talk", speaks: "en", wants: "", keepArrival: false })
    if (!j.ok) throw new Error("queue.join " + j.error?.code)
    const r = await reserved
    await s.req("match.ack", { reservationId: r.reservationId })
    const m = await matched
    stats.match.push(Date.now() - t0)
    s.close()
    const room = new Sock(`ws://127.0.0.1:${PORT}/ws/room/${m.roomId}?ticket=${encodeURIComponent(m.roomTicket)}`, ip)
    room.on("chat.message", (e) => { const at = Number(String(e.text).split("@")[1]); if (at && e.seat !== room.seat) stats.deliver.push(Date.now() - at) })
    let ended = false
    room.on("room.ended", () => (ended = true))
    const welcome = room.once("room.welcome", 15_000)
    await room.ready
    room.seat = (await welcome).seat
    stats.inRoom++
    stats.peak = Math.max(stats.peak, stats.inRoom)
    const until = Date.now() + CHAT_MS
    while (Date.now() < until && !ended) {
      await sleep(1800 + Math.random() * 1400)
      if (ended) break
      const a = await room.req("chat.send", { text: `m${stats.sent}@${Date.now()}` })
      if (a.ok) stats.sent++
      else stats.sendFail++
    }
    stats.inRoom--
    if (!ended) await room.req("room.leave")
    room.close()
    stats.done++
  } catch (e) {
    stats.errors.set(e.message, (stats.errors.get(e.message) ?? 0) + 1)
  }
}

async function run(n) {
  const dir = mkdtempSync(join(tmpdir(), "2up-load-"))
  const proc = spawn(process.execPath, ["--max-old-space-size=96", "--experimental-strip-types", "server/index.ts"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, ADMIN_TOKEN: "", TURNSTILE_SECRET: "", TRANSLATE_URL: "", SOCKETS_PER_IP: "30" },
    stdio: ["ignore", "ignore", "pipe"],
  })
  let stderr = ""
  proc.stderr.on("data", (d) => (stderr += d))
  let exited = null
  proc.on("exit", (code, sig) => (exited = sig ?? code))
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + "/v1/status")).ok) break } catch {} await sleep(100) }
  const stats = { match: [], deliver: [], sent: 0, sendFail: 0, done: 0, inRoom: 0, peak: 0, errors: new Map() }
  await sleep(1500)
  const base = Number(execFileSync("ps", ["-o", "rss=", "-p", String(proc.pid)], { encoding: "utf8" }).trim()) / 1024
  let rss = 0, cpu = 0
  const sample = setInterval(() => {
    try {
      const [r, c] = execFileSync("ps", ["-o", "rss=,%cpu=", "-p", String(proc.pid)], { encoding: "utf8" }).trim().split(/\s+/).map(Number)
      rss = Math.max(rss, r / 1024); cpu = Math.max(cpu, c)
    } catch {}
  }, 500)
  const t0 = Date.now()
  const all = []
  // everyone arrives within about ten seconds
  for (let i = 0; i < n; i++) { all.push(person(i + 1, stats)); if (i % Math.ceil(n / 100) === 0) await sleep(100) }
  await Promise.all(all)
  clearInterval(sample)
  const status = await fetch(BASE + "/v1/status").then((r) => r.status).catch(() => "down")
  proc.kill()
  rmSync(dir, { recursive: true, force: true })
  console.log(JSON.stringify({
    people: n, finished: stats.done, peakInChat: stats.peak, seconds: Math.round((Date.now() - t0) / 1000),
    matchMs: { p50: pct(stats.match, 50), p95: pct(stats.match, 95), max: Math.max(0, ...stats.match) },
    messages: stats.sent, held: stats.sendFail, deliverMs: { p50: pct(stats.deliver, 50), p95: pct(stats.deliver, 95), p99: pct(stats.deliver, 99), max: Math.max(0, ...stats.deliver) },
    received: stats.deliver.length, idleMemoryMb: Math.round(base), peakMemoryMb: Math.round(rss), peakCpuPct: Math.round(cpu), serverAfter: status, serverExited: exited,
    errors: Object.fromEntries(stats.errors), stderr: stderr.split("\n").filter((l) => l && !l.includes("ExperimentalWarning") && !l.includes("--trace-warnings") && !l.includes("TURNSTILE")).slice(0, 4),
  }))
  await sleep(500)
}

for (const n of process.argv.slice(2).map(Number).filter(Boolean)) await run(n)
