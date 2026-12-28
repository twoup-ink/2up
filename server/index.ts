import { createReadStream, existsSync, statSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { extname, join, normalize } from "node:path"

import { ageCached, ageCookie, BK_RE, cookies, deviceFromBk, deviceState, issueSession, issueTicket, readSession, SESSION_COOKIE, sessionCookie, type Session } from "./auth.ts"
import { CONTACT_TYPES, dailyQuestionId, PASS_PROMPTS } from "./catalog.ts"
import { addTreasuryMonth, chainStatus, polls, setToken, siweNonce, siweVerify, tokenPublic, tokenRecord, treasury, verifyLaunch, verifyToken } from "./community.ts"
import { config, features, type Region } from "./config.ts"
import { AppError, hub } from "./conn.ts"
import { dailyView, pruneDaily, recordDaily } from "./daily.ts"
import { db, ensureDevice } from "./db.ts"
import type { Seat } from "./games/types.ts"
import { activeRoomFor, attachRealtime, deviceBusy, findRoom, matcherHealthy, openReturnRoom } from "./realtime.ts"
import { clientIp, country, limit, safeDecode } from "./net.ts"
import { inbox, invite, pruneReturns, recordVote, respond, revoke } from "./returns.ts"
import type { Receipt, Room } from "./room.ts"
import { appealReport, caseView, heldNewcomer, noteAddress, pruneHolds, pruneQuickExits, recordReport, restrict, unrestrict } from "./safety.ts"
import { caseNumber, hmac, id, verify } from "./util.ts"

/** Three pass-it-on prompts that stay the same for one device all day, so a refresh never reshuffles them. */
function passPromptsFor(seed: string): string[] {
  const day = new Date().toISOString().slice(0, 10)
  const rank = (p: string) => hmac(`pass|${seed}|${day}|${p}`)
  return [...PASS_PROMPTS].sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).slice(0, 3)
}

/* ── helpers ───────────────────────────────────────────────────── */

type Handler = (ctx: Ctx) => unknown | Promise<unknown>
interface Ctx {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  body: Record<string, unknown>
  ip: string
  session: Session | null
  jar: Record<string, string>
  setCookie: (c: string) => void
}

function send(res: ServerResponse, status: number, data: unknown, headers: Record<string, string | string[]> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers })
  res.end(JSON.stringify(data))
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.method === "GET" || req.method === "HEAD") return {}
  let size = 0
  const chunks: Buffer[] = []
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 64 * 1024) throw new AppError("TOO_LARGE")
    chunks.push(c as Buffer)
  }
  if (!chunks.length) return {}
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    return v && typeof v === "object" ? v : {}
  } catch {
    throw new AppError("BAD_JSON")
  }
}

function need(s: Session | null): Session {
  if (!s) throw new AppError("SESSION_EXPIRED")
  return s
}

/** A session whose device is not paused or restricted: needed to start or accept any chat. */
function inGoodStanding(s: Session | null): Session {
  const v = need(s)
  const st = deviceState(v.did)
  if (st !== "ok") throw new AppError(st, undefined, 403)
  return v
}

/** Continent of a country, used to suggest a matching region. */
const REGION_OF: Record<string, Region> = {}
const R = (r: Region, list: string) => list.split(" ").forEach((c) => (REGION_OF[c] = r))
R("africa", "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW EH RE YT SH IO")
R("asia", "AF AM AZ BH BD BT BN KH CN GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE HK MO TW PS CY")
R("europe", "AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA XK FO GI GG IM JE AX SJ GL")
R("north-america", "AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US AI AW BM BQ VG KY CW GP MQ MS PR BL MF PM SX TC VI UM")
R("south-america", "AR BO BR CL CO EC GY PY PE SR UY VE FK GF GS")
R("oceania", "AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU AS CK PF GU NC NU NF MP PN TK WF CX CC HM")

const UI_LANGS = ["en", "ar", "zh-Hant", "vi", "ja", "es", "pt-BR", "id", "tr", "ko", "hi", "fr"]
/** Base language code, so "pt-BR" and "pt" count as the same language. */
const langBase = (v: unknown) => (typeof v === "string" && UI_LANGS.includes(v) ? (v.startsWith("zh") ? "zh" : v.split("-")[0]) : "en")

function receiptRoom(raw: unknown): { room: Room; seat: Seat } {
  const r = verify<Receipt>(typeof raw === "string" ? raw : null)
  const room = r ? findRoom(r.r) : null
  if (!r || !room || !room.ended || room.seats[r.s].did !== r.d) throw new AppError("NOT_FOUND", undefined, 404)
  return { room, seat: r.s }
}

/** Idempotent session creation: a retried request with the same key gets the same answer. */
const idem = new Map<string, { at: number; token: string; exp: number }>()

async function turnstileOk(token: unknown, ip: string): Promise<boolean> {
  if (!config.turnstileSecret) return true
  if (typeof token !== "string" || !token) return false
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: config.turnstileSecret, response: token, remoteip: ip }),
    })
    const j = (await r.json()) as { success?: boolean }
    return Boolean(j.success)
  } catch {
    return false
  }
}

/* ── API ───────────────────────────────────────────────────────── */

const routes: Record<string, Handler> = {
  "GET /v1/bootstrap": ({ req, session, jar }) => {
    const cty = country(req)
    const tok = tokenPublic()
    return {
      ok: true,
      session: session ? { exp: session.exp } : null,
      ageCached: ageCached(jar),
      turnstileSiteKey: config.turnstileSiteKey || null,
      marketOpen: !cty || !config.closedMarkets.includes(cty),
      suggestedRegion: (cty && REGION_OF[cty]) || "global",
      // Whether there is a country to show at all. Without one the browser does not ask about showing it.
      countryKnown: Boolean(cty),
      dailyQuestion: dailyQuestionId(),
      passPrompts: passPromptsFor(session?.did ?? "anon"),
      limits: { maxTopics: config.limits.maxTopics, maxGraphemes: config.limits.maxGraphemes, quietQueueAtMs: config.limits.quietQueueAtMs, genderWindowMs: config.limits.genderWindowMs, communityHours: config.limits.communityHours },
      features: { returns: features.returns, passItOn: features.passItOn, games: features.games },
      token: { address: tok.address, communityOrigin: `${config.publicOrigin}/community` },
    }
  },

  "POST /v1/session": async ({ body, req, ip, jar, setCookie }) => {
    limit(`session:${ip}`, config.sessionRate, 60_000)
    const bk = typeof body.bk === "string" ? body.bk : ""
    if (!BK_RE.test(bk)) throw new AppError("BAD_REQUEST")
    const key = typeof body.idem === "string" ? `${bk}|${body.idem.slice(0, 40)}` : ""
    const prior = key ? idem.get(key) : undefined
    if (prior && Date.now() - prior.at < 60_000) {
      setCookie(sessionCookie(prior.token))
      return { ok: true, exp: prior.exp }
    }
    if (!ageCached(jar) && body.declared !== true) throw new AppError("AGE_CHECK_REQUIRED")
    const cty = country(req)
    if (cty && config.closedMarkets.includes(cty)) throw new AppError("MARKET_CLOSED")
    if (!(await turnstileOk(body.turnstile, ip))) throw new AppError("BOT_CHECK_FAILED")
    const did = deviceFromBk(bk)
    const st = deviceState(did)
    if (st !== "ok") throw new AppError(st, undefined, 403)
    if (heldNewcomer(did, ip)) throw new AppError("RESTRICTED", undefined, 403)
    ensureDevice(did)
    noteAddress(did, ip)
    const { token, session } = issueSession(did, body.shareCountry === true ? cty : null, langBase(body.lang))
    if (key) idem.set(key, { at: Date.now(), token, exp: session.exp })
    setCookie(sessionCookie(token))
    setCookie(ageCookie())
    return { ok: true, exp: session.exp }
  },

  "POST /v1/ws-ticket": ({ session, body, req, ip }) => {
    limit(`ticket:${ip}`, 120, 60_000)
    const s = need(session)
    const cty = country(req)
    if (body.purpose === "room") {
      const room = findRoom(String(body.roomId ?? ""))
      if (!room || room.ended || room.seatOf(s.sid, s.did) === null) throw new AppError("ROOM_CLOSED", undefined, 410)
      return { ok: true, ticket: issueTicket(s, "room", "global", room.id) }
    }
    if (cty && config.closedMarkets.includes(cty)) throw new AppError("MARKET_CLOSED", undefined, 403)
    const st = deviceState(s.did)
    if (st !== "ok") throw new AppError(st, undefined, 403)
    if (heldNewcomer(s.did, ip)) throw new AppError("RESTRICTED", undefined, 403)
    noteAddress(s.did, ip)
    const region = (config.regions as readonly string[]).includes(String(body.region)) ? (body.region as Region) : "global"
    return { ok: true, ticket: issueTicket(s, "search", region) }
  },

  "GET /v1/active-room": ({ session }) => {
    if (!session) return { ok: true, roomId: null }
    return { ok: true, roomId: activeRoomFor(session.sid, session.did)?.id ?? null }
  },

  "POST /v1/rate": ({ body, ip }) => {
    limit(`after:${ip}`, 60, 60_000)
    const { room, seat } = receiptRoom(body.receipt)
    room.rate(seat, body.up === true)
    return { ok: true }
  },

  "POST /v1/passiton/pick": ({ body, ip }) => {
    limit(`after:${ip}`, 60, 60_000)
    const { room, seat } = receiptRoom(body.receipt)
    room.passOn(seat, body.promptId)
    return { ok: true }
  },

  "POST /v1/report": ({ body, ip }) => {
    limit(`report:${ip}`, 10, 600_000)
    const { room, seat } = receiptRoom(body.receipt)
    return { ok: true, ...room.lateReport(seat, String(body.category ?? "")) }
  },

  "POST /v1/returns/vote": ({ body, ip }) => {
    limit(`after:${ip}`, 60, 60_000)
    const { room, seat } = receiptRoom(body.receipt)
    if (!features.returns || room.kind !== "random" || !room.returnUnlocked) throw new AppError("NOT_READY")
    recordVote(room, seat, "pass", body.tokenHash)
    return { ok: true }
  },

  "POST /v1/returns/contact": ({ body, ip }) => {
    limit(`after:${ip}`, 60, 60_000)
    const { room, seat } = receiptRoom(body.receipt)
    if (room.kind !== "return") throw new AppError("NOT_READY")
    recordVote(room, seat, "contact", body.tokenHash)
    return { ok: true }
  },

  "POST /v1/returns/inbox": ({ body, ip }) => (limit(`inbox:${ip}`, 30, 60_000), { ok: true, ...inbox(body.items, body.present) }),
  "POST /v1/returns/invite": ({ session, body, ip }) => (limit(`meet:${ip}`, 30, 60_000), { ok: true, ...invite(inGoodStanding(session), body.token, body.mode, body.windowStart) }),
  "POST /v1/returns/respond": ({ session, body, ip }) => {
    limit(`meet:${ip}`, 30, 60_000)
    // Declining is always allowed; only accepting opens a chat.
    const s = body.accept === true ? inGoodStanding(session) : need(session)
    return { ok: true, ...respond(s, body.token, body.inviteId, body.accept, openReturnRoom, deviceBusy) }
  },
  "POST /v1/returns/revoke": ({ body, ip }) => (limit(`meet:${ip}`, 30, 60_000), { ok: true, ...revoke(body.token, body.block) }),

  "POST /v1/contact": async ({ body, ip }) => {
    limit(`contact:${ip}`, 5, 600_000)
    if (!(await turnstileOk(body.turnstile, ip))) throw new AppError("BOT_CHECK_FAILED")
    const type = CONTACT_TYPES.includes(String(body.type)) ? String(body.type) : "feedback"
    const message = String(body.message ?? "").trim().slice(0, 2000)
    if (!message) throw new AppError("BAD_REQUEST")
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 200) : ""
    const reference = caseNumber()
    db.prepare("INSERT INTO contact_message (ref, topic, message, email, created_at) VALUES (?, ?, ?, ?, ?)").run(reference, type, message, email, Date.now())
    // Abuse and takedown requests are tracked as cases the sender can follow.
    if (type === "abuse" || type === "takedown") {
      recordReport({ caseId: reference, roomId: "", reporter: `contact:${reference}`, reported: "", category: type === "abuse" ? "abuse" : "other", note: message, messages: [] })
      return { ok: true, reference, caseReceipt: reference }
    }
    return { ok: true, reference }
  },

  "POST /v1/translate": async ({ session, body, ip }) => {
    const s = need(session)
    limit(`tr:${ip}`, 60, 60_000)
    if (!features.remoteTranslation) throw new AppError("FEATURE_DISABLED")
    // A message leaves for the translation service only from a live chat, after the reader turned translation on in it.
    const room = activeRoomFor(s.sid, s.did)
    const seat = room?.seatOf(s.sid, s.did)
    if (!room || seat === null || seat === undefined || !room.translateOk[seat]) throw new AppError("TRANSLATE_OFF", undefined, 403)
    const text = String(body.text ?? "").slice(0, 1000)
    const to = langBase(body.to)
    const r = await fetch(config.translateUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: text, source: "auto", target: to, format: "text" }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    if (!r) throw new AppError("TRANSLATE_FAILED", undefined, 502)
    if (r.status === 429) throw new AppError("TRANSLATE_QUOTA", undefined, 429)
    if (!r.ok) throw new AppError("TRANSLATE_FAILED", undefined, 502)
    const j = (await r.json()) as { translatedText?: string }
    return { ok: true, text: j.translatedText ?? "" }
  },

  /* Today's question: the browser key says which device is asking, exactly as it does for a session. */
  "POST /v1/daily": ({ body, ip }) => {
    limit(`daily:${ip}`, 60, 60_000)
    const bk = typeof body.bk === "string" && BK_RE.test(body.bk) ? body.bk : null
    return dailyView(bk ? deviceFromBk(bk) : null)
  },
  "POST /v1/daily/answer": ({ body, ip }) => {
    limit(`daily-answer:${ip}`, 20, 60_000)
    const bk = typeof body.bk === "string" ? body.bk : ""
    if (!BK_RE.test(bk)) throw new AppError("BAD_REQUEST")
    const did = deviceFromBk(bk)
    recordDaily(did, body.choice)
    return dailyView(did)
  },

  "GET /v1/stats": () => {
    const n = hub.online()
    const visible = n >= config.statsMinVisible
    return { ok: true, visible, count: visible ? n : 0 }
  },

  "GET /v1/status": () => {
    let database = true
    try {
      db.prepare("SELECT 1").get()
    } catch {
      database = false
    }
    return { ok: true, at: new Date().toISOString(), checks: { database, realtime: true, matching: matcherHealthy() && config.closedMarkets[0] !== "*" } }
  },

  /* community */
  "GET /community/api/token": () => tokenPublic(),
  "GET /community/api/chain": ({ ip }) => (limit(`chain:${ip}`, 60, 60_000), chainStatus()),
  "GET /community/api/polls": () => polls(),
  "GET /community/api/treasury": () => treasury(),
  "GET /community/api/verify/token": ({ url, ip }) => (limit(`verify:${ip}`, 30, 60_000), verifyToken(url.searchParams.get("address"))),
  "GET /community/api/verify/launch": ({ url, ip }) => (limit(`verify:${ip}`, 30, 60_000), verifyLaunch(url.searchParams.get("tx"))),
  "POST /community/api/siwe/nonce": ({ ip }) => (limit(`nonce:${ip}`, 30, 60_000), siweNonce()),
  "POST /community/api/siwe/verify": ({ body, ip }) => (limit(`siwe:${ip}`, 20, 60_000), siweVerify(body)),
}

/** `/v1/case/<receipt>` and `/v1/case/<receipt>/appeal`. */
const CASE_PATH = /^\/v1\/case\/([A-Za-z0-9_-]{10,40})(\/appeal)?$/

function caseRoute(method: string, path: string): Handler | null {
  const m = CASE_PATH.exec(path)
  if (!m) return null
  const receipt = m[1]
  if (method === "GET" && !m[2]) {
    return () => {
      const c = caseView(receipt)
      if (!c) throw new AppError("NOT_FOUND", undefined, 404)
      return { ok: true, case: c }
    }
  }
  if (method === "POST" && m[2]) {
    return ({ body, ip }) => {
      limit(`appeal:${ip}`, 5, 600_000)
      const note = String(body.note ?? "").trim().slice(0, 1000)
      if (!note) throw new AppError("BAD_REQUEST")
      if (!appealReport(receipt, note)) throw new AppError("NOT_FOUND", undefined, 404)
      return { ok: true }
    }
  }
  return null
}

/* ── admin: loopback only, plus a token ────────────────────────── */

function isLoopback(req: IncomingMessage) {
  const a = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "")
  const forwarded = req.headers["x-forwarded-for"] || req.headers["x-real-ip"]
  return (a === "127.0.0.1" || a === "::1") && !forwarded
}

const STARTED = Date.now()

const admin: Record<string, Handler> = {
  "GET /admin/api/reports": ({ url }) => {
    const status = url.searchParams.get("status") ?? "open"
    const st = status === "open" ? "received" : status
    const rows = db.prepare("SELECT * FROM report WHERE status = ? OR status = 'in_review' AND ? = 'received' OR ? = 'all' ORDER BY created_at DESC LIMIT 200").all(st, st, st) as Record<string, unknown>[]
    // What is known about the reported device, so one case can be judged against its history.
    const dev = db.prepare("SELECT reports_against, restricted_until FROM device WHERE id = ?")
    const reports = rows.map((r) => {
      const d = dev.get(String(r.reported)) as { reports_against: number; restricted_until: number } | undefined
      return { ...r, reportsAgainst: d?.reports_against ?? 0, restrictedUntil: d?.restricted_until ?? 0 }
    })
    return { ok: true, reports }
  },
  "GET /admin/api/overview": () => {
    const t = Date.now()
    const n = (sql: string, ...args: (string | number)[]) => (db.prepare(sql).get(...args) as { n: number }).n
    return {
      ok: true,
      online: hub.online(),
      reportsOpen: n("SELECT COUNT(*) AS n FROM report WHERE status IN ('received', 'in_review')"),
      appeals: n("SELECT COUNT(*) AS n FROM report WHERE appeal != '' AND status = 'in_review'"),
      restricted: n("SELECT COUNT(*) AS n FROM device WHERE restricted_until > ?", t),
      contactOpen: n("SELECT COUNT(*) AS n FROM contact_message WHERE status = 'open'"),
      devices: n("SELECT COUNT(*) AS n FROM device"),
      dailyAnswers: n("SELECT COUNT(*) AS n FROM daily_answer WHERE day = ?", Math.floor(t / 86_400_000)),
      passes: n("SELECT COUNT(*) AS n FROM meet_link WHERE revoked = 0 AND converted = 0 AND expires_at > ?", t),
      humanCheck: Boolean(config.turnstileSecret),
      memoryMb: Math.round(process.memoryUsage().rss / 1_048_576),
      upSince: STARTED,
    }
  },
  "GET /admin/api/devices": () => ({
    ok: true,
    devices: db.prepare("SELECT id, created_at, restricted_until, reports_against FROM device WHERE restricted_until > ? ORDER BY restricted_until DESC LIMIT 200").all(Date.now()),
  }),
  "POST /admin/api/devices/clear": ({ body }) => {
    if (!unrestrict(String(body.id))) throw new AppError("NOT_FOUND", undefined, 404)
    return { ok: true }
  },
  "POST /admin/api/contact/state": ({ body }) => {
    const status = String(body.status ?? "")
    if (status !== "open" && status !== "done") throw new AppError("BAD_REQUEST")
    const r = db.prepare("UPDATE contact_message SET status = ? WHERE ref = ?").run(status, String(body.ref))
    if (!r.changes) throw new AppError("NOT_FOUND", undefined, 404)
    return { ok: true }
  },
  "POST /admin/api/reports/resolve": ({ body }) => {
    const outcome = String(body.outcome ?? "")
    const action = String(body.action ?? "none")
    const rep = db.prepare("SELECT reported FROM report WHERE case_id = ?").get(String(body.caseId)) as { reported: string } | undefined
    if (!rep) throw new AppError("NOT_FOUND")
    db.prepare("UPDATE report SET status = ?, outcome = ?, updated_at = ? WHERE case_id = ?").run(action === "none" ? "closed" : "actioned", outcome, Date.now(), String(body.caseId))
    if (outcome) db.prepare("INSERT INTO report_action (case_id, action, at) VALUES (?, ?, ?)").run(String(body.caseId), outcome, Date.now())
    if (action === "restrict") restrict(rep.reported, Date.now() + Number(body.days ?? 7) * 86_400_000)
    if (action === "clear") unrestrict(rep.reported)
    return { ok: true }
  },
  "GET /admin/api/contact": () => ({ ok: true, messages: db.prepare("SELECT * FROM contact_message ORDER BY created_at DESC LIMIT 200").all() }),
  "GET /admin/api/token": () => ({ ok: true, token: tokenRecord() }),
  "POST /admin/api/token": ({ body }) => ({ ok: true, token: setToken(body as never) }),
  "POST /admin/api/polls": ({ body }) => {
    const options = Array.isArray(body.options) ? body.options.map(String).filter(Boolean).slice(0, 6) : []
    if (!body.question || options.length < 2) throw new AppError("BAD_REQUEST")
    const pid = id(8)
    db.prepare("INSERT INTO poll (id, question, options, created_at, closes_at) VALUES (?, ?, ?, ?, ?)").run(pid, String(body.question), JSON.stringify(options), Date.now(), Number(body.closesAt ?? 0))
    return { ok: true, id: pid }
  },
  "POST /admin/api/polls/close": ({ body }) => (db.prepare("UPDATE poll SET open = 0 WHERE id = ?").run(String(body.id)), { ok: true }),
  "POST /admin/api/treasury": ({ body }) => addTreasuryMonth(body),
  "POST /admin/api/reports/state": ({ body }) => {
    const state = String(body.state ?? "")
    if (!["received", "in_review", "actioned", "closed"].includes(state)) throw new AppError("BAD_REQUEST")
    const r = db.prepare("UPDATE report SET status = ?, updated_at = ? WHERE case_id = ?").run(state, Date.now(), String(body.caseId))
    if (!r.changes) throw new AppError("NOT_FOUND", undefined, 404)
    return { ok: true }
  },
  "GET /admin/api/stats": () => ({
    ok: true,
    online: hub.online(),
    reportsOpen: (db.prepare("SELECT COUNT(*) AS n FROM report WHERE status IN ('received', 'in_review')").get() as { n: number }).n,
    passes: (db.prepare("SELECT COUNT(*) AS n FROM meet_link WHERE revoked = 0 AND converted = 0 AND expires_at > ?").get(Date.now()) as { n: number }).n,
  }),
}

/* ── static ────────────────────────────────────────────────────── */

/** Built client. STATIC_DIR lets a local test harness serve another build against this engine. */
const DIST = process.env.STATIC_DIR ?? join(process.cwd(), "dist")
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".json": "application/json", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".mp4": "video/mp4" }
function serveStatic(url: URL, res: ServerResponse): boolean {
  if (!existsSync(DIST)) return false
  const decoded = safeDecode(url.pathname)
  if (decoded === null || decoded.includes("\0")) return false
  let p = normalize(decoded).replace(/^(\.\.[/\\])+/, "")
  let file = join(DIST, p)
  if (!file.startsWith(DIST)) return false
  // A folder with its own index.html (a separate static page) is served as that page.
  if (existsSync(file) && statSync(file).isDirectory() && existsSync(join(file, "index.html"))) {
    file = join(file, "index.html")
    p = "/index.html"
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(p)) return false
    file = join(DIST, "index.html")
    p = "/index.html"
  }
  const immutable = p.startsWith("/assets/")
  const headers: Record<string, string> = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" }
  if (extname(file) === ".html") headers["content-security-policy"] = CSP
  res.writeHead(200, headers)
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res)
  return true
}

/* ── server ────────────────────────────────────────────────────── */

const SECURITY: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
}
if (config.secureCookies) SECURITY["strict-transport-security"] = "max-age=31536000; includeSubDomains"

/** Pages may load code only from this site and the human check; chat sockets only to this site. */
const WS_ORIGIN = config.publicOrigin.replace(/^http/, "ws")
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${WS_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ")

const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY)) res.setHeader(k, v)
  let url: URL
  try {
    url = new URL(req.url ?? "/", "http://x")
  } catch {
    return send(res, 400, { ok: false, error: { code: "BAD_REQUEST" } })
  }
  const key = `${req.method} ${url.pathname}`
  const isAdmin = url.pathname.startsWith("/admin/api/")
  // The moderation page and its API exist only for a direct local connection, never through the proxy.
  if (url.pathname.startsWith("/admin") && !isLoopback(req)) return send(res, 404, { ok: false, error: { code: "NOT_FOUND" } })
  const h = isAdmin ? admin[key] : (routes[key] ?? caseRoute(req.method ?? "", url.pathname))
  if (!h) {
    try {
      if ((req.method === "GET" || req.method === "HEAD") && !url.pathname.startsWith("/v1/") && !isAdmin && serveStatic(url, res)) return
    } catch (e) {
      console.error(e)
    }
    if (res.headersSent) return void res.end()
    return send(res, 404, { ok: false, error: { code: "NOT_FOUND" } })
  }
  try {
    if (isAdmin && (!isLoopback(req) || !config.adminToken || req.headers.authorization !== `Bearer ${config.adminToken}`)) throw new AppError("FORBIDDEN", undefined, 403)
    const body = await readBody(req)
    const jar = cookies(req.headers.cookie)
    const setCookies: string[] = []
    const ctx: Ctx = { req, res, url, body, ip: clientIp(req), session: readSession(jar[SESSION_COOKIE]), jar, setCookie: (c) => setCookies.push(c) }
    const out = await h(ctx)
    if (!res.headersSent) send(res, 200, out, setCookies.length ? { "set-cookie": setCookies } : {})
  } catch (e) {
    if (e instanceof AppError) {
      const status = e.status !== 400 ? e.status : e.code === "FORBIDDEN" ? 403 : e.code === "NOT_FOUND" ? 404 : e.code === "RATE_LIMITED" ? 429 : e.code === "SESSION_EXPIRED" ? 401 : 400
      return send(res, status, { ok: false, error: { code: e.code, ...e.extra } })
    }
    console.error(e)
    if (!res.headersSent) send(res, 500, { ok: false, error: { code: "generic" } })
    else res.end()
  }
})

/* ── housekeeping ──────────────────────────────────────────────── */

/** Hourly: forget what no longer serves anyone, so memory and the database stay small. */
function prune() {
  const t = Date.now()
  const day = 86_400_000
  for (const [k, v] of idem) if (t - v.at > 60_000) idem.delete(k)
  try {
    pruneQuickExits(t)
    pruneReturns(t)
    pruneDaily(t)
    pruneHolds(t)
    db.prepare("DELETE FROM rating WHERE created_at < ?").run(t - 180 * day)
    db.prepare("DELETE FROM pass_on WHERE created_at < ?").run(t - 30 * day)
    // Devices with a clean record are forgotten after a month; they are re-created on their next visit.
    db.prepare("DELETE FROM device WHERE created_at < ? AND restricted_until < ? AND flagged_until < ? AND reports_against = 0").run(t - 30 * day, t, t)
  } catch (e) {
    console.error("prune failed", e)
  }
}
prune()
setInterval(prune, 3600_000).unref()

// One bad request must never take everyone's chats down with it.
process.on("unhandledRejection", (e) => console.error("unhandledRejection", e))
process.on("uncaughtException", (e) => console.error("uncaughtException", e))

const rt = attachRealtime(server)

if (config.env === "production") {
  if (config.secret === "dev-secret-change-me" || config.secret.length < 32) {
    console.error("APP_SECRET must be set in production (32+ random characters)")
    process.exit(1)
  }
  if (!config.turnstileSecret) console.warn("warning: no TURNSTILE_SECRET, the human check is off")
  if (!config.publicOrigin.startsWith("https://")) console.warn("warning: PUBLIC_ORIGIN is not https, cookies are not marked Secure")
}

server.on("error", (e) => {
  console.error("could not start:", e.message)
  process.exit(1)
})
server.listen(config.port, config.host, () => console.log(`engine on http://${config.host}:${config.port}`))

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    rt.close()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  })
