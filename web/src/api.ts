/** Client side of the engine: REST over the session cookie, the two sockets, and the stores kept on this device. */

/* ── server shapes ─────────────────────────────────────────────── */

export interface Boot {
  session: { exp: number } | null
  ageCached: boolean
  turnstileSiteKey: string | null
  marketOpen: boolean
  suggestedRegion: string
  countryKnown?: boolean
  dailyQuestion: string
  passPrompts: string[]
  limits: { maxTopics: number; maxGraphemes: number; quietQueueAtMs: number; genderWindowMs?: number; communityHours?: number }
  features: { returns: boolean; passItOn: boolean; games: boolean }
  token: { address: string | null; communityOrigin: string }
}

export type Seat = 0 | 1

export interface Outcome {
  done: boolean
  coop?: "win" | "lose" | "done"
  score?: number
  winner?: Seat | null
}

export interface Game {
  type: string
  gameId: string
  roundId: string | number
  version: number
  done: boolean
  seat: Seat
  outcome?: Outcome
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  view: Record<string, any>
}

export type Series = Record<string, [number, number]>
export interface Invite {
  gameType: string
  fromMe: boolean
  until: number
}

export interface Welcome {
  roomId: string
  seat: Seat
  kind: "random" | "return"
  partnerColor: string
  partnerConnected: boolean
  resumed: boolean
  seq: number
  startDate: string
  sharedInterest: string | null
  partnerCountry: string | null
  partnerGender?: "m" | "f" | null
  /** The partner's public key for end-to-end encryption, once their browser has announced it. */
  partnerKey?: string | null
  play?: boolean
  practice: boolean
  commonLanguage: boolean
  question: { id: string; state: "open" | "revealed"; mine: string | null; theirs?: string | null } | null
  passedPrompt: string | null
  game: Game | null
  series: Series
  invite: Invite | null
  features: { games: boolean; returns: boolean; remoteTranslation: boolean }
}

export interface EndInfo {
  reason: string
  closeReceipt: string | null
  qualified: boolean
  eligible: boolean
  kind: "random" | "return"
  roomId: string
  welcome: Welcome | null
}

/* ── REST ──────────────────────────────────────────────────────── */

export class ApiError extends Error {
  code: string
  status: number
  extra: Record<string, unknown>
  constructor(code: string, status = 0, extra: Record<string, unknown> = {}) {
    super(code)
    this.code = code
    this.status = status
    this.extra = extra
  }
}

/** No body means GET; a body means a JSON POST. Auth is the same-origin session cookie. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = Record<string, any>>(path: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    })
  } catch {
    throw new ApiError("offline")
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const j: any = await r.json().catch(() => null)
  if (!r.ok || !j?.ok) throw new ApiError(j?.error?.code ?? "generic", r.status, j?.error ?? {})
  return j as T
}

/** Community endpoints answer plain JSON and are read without status checks. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function capi<T = Record<string, any>>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/community/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return (await r.json()) as T
}

/* ── random keys and hashes ────────────────────────────────────── */

export function b64url(bytes: Uint8Array): string {
  let s = ""
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}
/** 32 random bytes, base64url without padding (43 characters). */
export const randomKey = () => b64url(crypto.getRandomValues(new Uint8Array(32)))
export async function sha256(s: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))))
}

/** Per-browser key sent when a session starts. Never shown, never tied to a person. */
export function browserKey(): string {
  let k = localStorage.getItem("app.bk")
  if (!k || !/^[A-Za-z0-9_-]{22,64}$/.test(k)) {
    k = randomKey()
    localStorage.setItem("app.bk", k)
  }
  return k
}

const UI_LANGS = ["en", "ar", "zh-Hant", "vi", "ja", "es", "pt-BR", "id", "tr", "ko", "hi", "fr"]
/** The language this browser writes in, as one of the codes the server compares for language games. */
export function chatLang(): string {
  for (const raw of navigator.languages ?? [navigator.language]) {
    const l = raw.toLowerCase()
    if (l.startsWith("zh")) return "zh-Hant"
    if (l.startsWith("pt")) return "pt-BR"
    const hit = UI_LANGS.find((x) => x.toLowerCase() === l.split("-")[0])
    if (hit) return hit
  }
  return "en"
}

/* ── stores ────────────────────────────────────────────────────── */

export interface Store<T> {
  get(): T
  set(v: Partial<T> | ((v: T) => T)): void
  clear(): void
  subscribe(fn: () => void): () => void
}

export function store<T extends object>(key: string | null, defaults: () => T): Store<T> {
  let value: T = defaults()
  if (key) {
    try {
      const raw = localStorage.getItem(key)
      if (raw) value = { ...defaults(), ...JSON.parse(raw) }
    } catch {
      /* unreadable: start fresh */
    }
  }
  const subs = new Set<() => void>()
  const emit = () => subs.forEach((s) => s())
  return {
    get: () => value,
    set(v) {
      value = typeof v === "function" ? v(value) : { ...value, ...v }
      if (key) {
        try {
          localStorage.setItem(key, JSON.stringify(value))
        } catch {
          /* storage full or blocked */
        }
      }
      emit()
    },
    clear() {
      value = defaults()
      if (key) localStorage.removeItem(key)
      emit()
    },
    subscribe(fn) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
  }
}

export interface Prefs {
  region: string
  regionChosen: boolean
  topics: string[]
  intent: "talk" | "play" | "practice"
  speaks: string
  wants: string
  /** What you told us you are: man, woman, or nothing. */
  gender: "" | "m" | "f"
  /** Games you're up for in Play mode, three at most. Empty means any game. */
  games: string[]
  /** Who you want to be paired with. */
  seeks: "any" | "m" | "f"
  shareCountry: boolean
  shareCountryAsked: boolean
  translate: boolean
  recentGames: string[]
  sound: boolean
  largeText: boolean
  reduceMotion: boolean
}
export const prefs = store<Prefs>("app.settings.v1", () => ({
  region: "global",
  regionChosen: false,
  topics: [],
  intent: "talk",
  speaks: "",
  wants: "",
  gender: "",
  games: [],
  seeks: "any",
  shareCountry: false,
  shareCountryAsked: false,
  translate: true,
  recentGames: [],
  sound: true,
  largeText: false,
  reduceMotion: false,
}))

/** True when this device asked for less motion, in Settings or in the system. */
export const lessMotion = () => prefs.get().reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches

let audio: AudioContext | null = null
/** A short two-note square-wave chime, played when a partner is found and Sound is on. */
export const matchSound = () => chime([659.25, 987.77])

function chime(notes: number[]) {
  if (!prefs.get().sound) return
  try {
    audio ??= new AudioContext()
    const t = audio.currentTime
    for (const [i, f] of notes.entries()) {
      const o = audio.createOscillator(), g = audio.createGain()
      o.type = "square"
      o.frequency.value = f
      g.gain.setValueAtTime(0, t + i * 0.11)
      g.gain.linearRampToValueAtTime(0.06, t + i * 0.11 + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.16)
      o.connect(g).connect(audio.destination)
      o.start(t + i * 0.11)
      o.stop(t + i * 0.11 + 0.18)
    }
  } catch {
    /* audio blocked: stay silent */
  }
}

export interface ContactItem {
  local: string
  token: string
  kind: "pending" | "pendingContact" | "pass" | "contact"
  nickname: string
  addedAt: number
  roomId: string
  expiresAt?: number
  lastJointChatAt?: number
  presenceOn?: boolean
}
export const contacts = store<{ items: ContactItem[] }>("app.contacts.v1", () => ({ items: [] }))

/** Makes a local meet-again secret. Only its hash goes to the server now; the token proves it later. */
export async function newVote(kind: "pending" | "pendingContact", roomId: string) {
  const token = randomKey()
  contacts.set((d) => ({ items: [...d.items, { local: randomKey().slice(0, 10), token, kind, nickname: "", addedAt: Date.now(), roomId }] }))
  return { token, tokenHash: await sha256(token) }
}

export const liveContacts = (items: ContactItem[]) => items.filter((x) => (x.kind === "pass" || x.kind === "contact") && (!x.expiresAt || x.expiresAt > Date.now()))

export interface InboxItem {
  i: number
  kind: "none" | "pass" | "contact"
  state?: string
  expiresAt?: number
  lastJointChatAt?: number
  partnerOnline?: boolean
  invitations?: { inviteId: string; fromMe: boolean; state: string; mode?: string; windowStart?: number; roomId?: string }[]
}

/** Latest inbox answer per local item, kept in memory for the contacts page. */
export const inboxCache = store<{ byLocal: Record<string, InboxItem> }>(null, () => ({ byLocal: {} }))

/** Asks the server about every local item, then merges the answers. Errors are ignored: the next poll tries again. */
export async function pollInbox(onInvite?: (item: ContactItem, inv: NonNullable<InboxItem["invitations"]>[number]) => void) {
  const items = contacts.get().items
  if (!items.length) return
  let res: { items: InboxItem[] }
  try {
    res = await api("/v1/returns/inbox", {
      items: items.map((p) => ({ token: p.token, presenceOn: p.kind === "contact" ? Boolean(p.presenceOn) : undefined })),
      present: document.visibilityState === "visible",
    })
  } catch {
    return
  }
  const now = Date.now()
  const byLocal: Record<string, InboxItem> = { ...inboxCache.get().byLocal }
  let madeContact = false
  const next: ContactItem[] = []
  items.forEach((p, idx) => {
    const x = res.items.find((b) => b.i === idx)
    if (!x) return void next.push(p)
    byLocal[p.local] = x
    if (x.kind === "none") {
      // A one-sided vote gets a few minutes for the other side to answer.
      if ((p.kind === "pending" || p.kind === "pendingContact") && now - p.addedAt < 11 * 60_000) next.push(p)
      return
    }
    if (x.kind === "pass" && p.kind === "pending") return void next.push({ ...p, kind: "pass", expiresAt: x.expiresAt })
    if (x.kind === "pass" && x.state === "converted") return
    if (x.kind === "contact" && p.kind !== "contact") {
      madeContact = true
      return void next.push({ ...p, kind: "contact", expiresAt: x.expiresAt })
    }
    if (p.expiresAt !== x.expiresAt) return void next.push({ ...p, expiresAt: x.expiresAt, lastJointChatAt: x.lastJointChatAt })
    next.push(p)
  })
  // Items added while the request was in flight are kept as they are.
  const added = contacts.get().items.filter((x) => !items.includes(x))
  contacts.set({ items: [...next, ...added] })
  inboxCache.set({ byLocal })
  if (madeContact) passport.set((b) => (b.paused ? b : withBadges({ ...b, savedContact: true })))
  if (onInvite) for (const p of next) for (const inv of byLocal[p.local]?.invitations ?? []) onInvite(p, inv)
}

/* ── passport: kept only on this device ────────────────────────── */

export interface Passport {
  v: 1
  paused: boolean
  chats: number
  flags: string[]
  practiceChats: number
  gamesFinished: string[]
  coopRooms: string[]
  savedContact: boolean
  streaksOn: boolean
  streakDates: string[]
  bestStreak: number
  badges: string[]
  countedRooms: string[]
}
const emptyPassport = (): Passport => ({
  v: 1,
  paused: false,
  chats: 0,
  flags: [],
  practiceChats: 0,
  gamesFinished: [],
  coopRooms: [],
  savedContact: false,
  streaksOn: false,
  streakDates: [],
  bestStreak: 0,
  badges: [],
  countedRooms: [],
})
export const passport = store<Passport>("app.passport.v1", emptyPassport)

export const CONTINENTS: Record<string, string> = {}
const C = (name: string, list: string) => list.split(" ").forEach((c) => (CONTINENTS[c] = name))
C("africa", "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW EH RE YT SH IO")
C("asia", "AF AM AZ BH BD BT BN KH CN GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE HK MO TW PS CY")
C("europe", "AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA XK FO GI GG IM JE AX SJ GL")
C("north-america", "AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US AI AW BM BQ VG KY CW GP MQ MS PR BL MF PM SX TC VI UM")
C("south-america", "AR BO BR CL CO EC GY PY PE SR UY VE FK GF GS")
C("oceania", "AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU AS CK PF GU NC NU NF MP PN TK WF CX CC HM")
C("antarctica", "AQ TF BV")
export const ALL_FLAGS = Object.keys(CONTINENTS).length

export const continentsOf = (p: Passport) => [...new Set(p.flags.map((f) => CONTINENTS[f]).filter((c) => c && c !== "antarctica"))]

const dayNum = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number)
  return Math.round(Date.UTC(y, m - 1, dd) / 86_400_000)
}
export const today = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now())

/** Consecutive days ending today or yesterday. */
export function currentStreak(p: Passport, at = today()): number {
  if (!p.streaksOn || !p.streakDates.length) return 0
  const days = [...new Set(p.streakDates.map(dayNum))].sort((a, b) => b - a)
  const d = dayNum(at)
  if (days[0] !== d && days[0] !== d - 1) return 0
  let n = 1
  for (let i = 1; i < days.length && days[i] === days[i - 1] - 1; i++) n++
  return n
}

export const COOP_GAMES = ["G11", "G12", "G13", "G16", "G17", "G18"]

export const BADGES: { id: string; label: string; target: number; test: (p: Passport) => number }[] = [
  ...[1, 5, 10, 25, 50, 100].map((n) => ({ id: `flags-${n}`, label: n === 1 ? "First flag" : `${n} flags`, target: n, test: (p: Passport) => p.flags.length })),
  ...[2, 4, 6].map((n) => ({ id: `continents-${n}`, label: n === 6 ? "Every continent" : `${n} continents`, target: n, test: (p: Passport) => continentsOf(p).length })),
  { id: "chats-10", label: "10 chats", target: 10, test: (p) => p.chats },
  { id: "chats-100", label: "100 chats", target: 100, test: (p) => p.chats },
  { id: "streak-3", label: "3 days in a row", target: 3, test: (p) => (p.streaksOn ? Math.max(p.bestStreak, currentStreak(p)) : 0) },
  { id: "streak-7", label: "A week in a row", target: 7, test: (p) => (p.streaksOn ? Math.max(p.bestStreak, currentStreak(p)) : 0) },
  { id: "play-5", label: "5 games", target: 5, test: (p) => p.gamesFinished.length },
  { id: "language-5", label: "Language buddy", target: 5, test: (p) => p.practiceChats },
  { id: "connection-1", label: "First contact", target: 1, test: (p) => (p.savedContact ? 1 : 0) },
  { id: "teamwork-5", label: "Teamwork", target: 5, test: (p) => p.coopRooms.length },
]

/** Adds every badge now earned. Badges are never taken away. */
export function withBadges(p: Passport): Passport {
  const earned = BADGES.filter((b) => !p.badges.includes(b.id) && b.test(p) >= b.target).map((b) => b.id)
  return earned.length ? { ...p, badges: [...p.badges, ...earned] } : p
}

/** A chat counts once both people took part enough (the server says when, with room.qualified). */
export function recordChat(w: Welcome) {
  passport.set((c) => {
    if (c.paused || c.countedRooms.includes(w.roomId)) return c
    const f: Passport = { ...c, chats: c.chats + 1, countedRooms: [...c.countedRooms, w.roomId].slice(-200) }
    const cc = w.partnerCountry?.toUpperCase()
    if (cc && CONTINENTS[cc] && !f.flags.includes(cc)) f.flags = [...f.flags, cc]
    if (w.practice) f.practiceChats++
    if (f.streaksOn && !f.streakDates.includes(w.startDate)) {
      f.streakDates = [...f.streakDates, w.startDate].slice(-400)
      f.bestStreak = Math.max(f.bestStreak, currentStreak(f, w.startDate))
    }
    return withBadges(f)
  })
}

export function recordGame(type: string, roomId: string) {
  passport.set((c) => {
    if (c.paused) return c
    const m = { ...c }
    if (!m.gamesFinished.includes(type)) m.gamesFinished = [...m.gamesFinished, type]
    if (COOP_GAMES.includes(type) && !m.coopRooms.includes(roomId)) m.coopRooms = [...m.coopRooms, roomId].slice(-50)
    return withBadges(m)
  })
}

export function setStreaks(on: boolean) {
  passport.set((p) => (on ? withBadges({ ...p, streaksOn: true }) : { ...p, streaksOn: false, streakDates: [] }))
}

export const flag = (cc: string) => String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))

/* ── sockets ───────────────────────────────────────────────────── */

export type Reply<T = Record<string, unknown>> = { ok: true; result: T } | { ok: false; error: { code: string; [k: string]: unknown } }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ev = { type: string; [k: string]: any }

/**
 * One socket. Requests are `{v:1,type,requestId,payload}` and resolve with the reply (never reject);
 * events arrive flat. Sends an app-level ping every 20 seconds.
 */
export class Sock {
  ws: WebSocket | null = null
  private n = 0
  private pending = new Map<string, { res: (r: Reply) => void; timer: ReturnType<typeof setTimeout> }>()
  private ping: ReturnType<typeof setInterval> | undefined
  closedByUs = false
  onEvent: (e: Ev) => void
  onClose: (code: number) => void
  constructor(onEvent: (e: Ev) => void, onClose: (code: number) => void) {
    this.onEvent = onEvent
    this.onClose = onClose
  }

  open(path: string, ticket: string): Promise<void> {
    const proto = location.protocol === "https:" ? "wss" : "ws"
    const ws = new WebSocket(`${proto}://${location.host}${path}?ticket=${encodeURIComponent(ticket)}`)
    this.ws = ws
    return new Promise((resolve, reject) => {
      let opened = false
      ws.onopen = () => {
        opened = true
        this.ping = setInterval(() => this.raw({ type: "ping" }), 20_000)
        resolve()
      }
      ws.onmessage = (ev) => {
        let m: Ev & { replyTo?: string; ok?: boolean; result?: unknown; error?: { code: string } }
        try {
          m = JSON.parse(ev.data)
        } catch {
          return
        }
        if (m.replyTo !== undefined) {
          const p = this.pending.get(m.replyTo)
          if (!p) return
          clearTimeout(p.timer)
          this.pending.delete(m.replyTo)
          p.res(m.ok ? { ok: true, result: (m.result ?? {}) as Record<string, unknown> } : { ok: false, error: m.error ?? { code: "generic" } })
          return
        }
        if (m.type !== "pong") this.onEvent(m)
      }
      ws.onclose = (ev) => {
        clearInterval(this.ping)
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.res({ ok: false, error: { code: "offline" } })
        }
        this.pending.clear()
        if (!opened) reject(new ApiError("offline"))
        else if (!this.closedByUs) this.onClose(ev.code)
      }
      ws.onerror = () => {}
    })
  }

  raw(m: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ v: 1, ...m }))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request<T = Record<string, any>>(type: string, payload: unknown = {}, timeoutMs = 10_000): Promise<Reply<T>> {
    const requestId = `${Date.now().toString(36)}${(this.n++).toString(36)}`
    return new Promise((res) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return res({ ok: false, error: { code: "offline" } })
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        res({ ok: false, error: { code: "timeout" } })
      }, timeoutMs)
      this.pending.set(requestId, { res: res as (r: Reply) => void, timer })
      this.raw({ type, requestId, payload })
    })
  }

  close() {
    this.closedByUs = true
    clearInterval(this.ping)
    try {
      this.ws?.close(1000)
    } catch {
      /* already closed */
    }
    this.ws = null
  }
}

/* ── translation on this device ────────────────────────────────── */

/** The language most people write in, by country: a hint for when the browser cannot detect it. */
const COUNTRY_LANG: Record<string, string> = {
  ID: "id", MY: "ms", JP: "ja", KR: "ko", CN: "zh", TW: "zh-Hant", HK: "zh-Hant", VN: "vi", TH: "th", PH: "tl", IN: "hi", TR: "tr", RU: "ru", UA: "uk", PL: "pl", NL: "nl",
  DE: "de", AT: "de", FR: "fr", IT: "it", ES: "es", MX: "es", AR: "es", CO: "es", CL: "es", PE: "es", VE: "es", BR: "pt", PT: "pt", SA: "ar", EG: "ar", AE: "ar", MA: "ar", DZ: "ar", IQ: "ar",
  US: "en", GB: "en", AU: "en", CA: "en", NZ: "en", IE: "en", NG: "en", ZA: "en",
}

interface BrowserTranslator {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<{ translate(t: string): Promise<string> }>
}
interface BrowserDetector {
  create(): Promise<{ detect(t: string): Promise<{ detectedLanguage: string; confidence: number }[]> }>
}
const browserTranslator = () => (self as unknown as { Translator?: BrowserTranslator }).Translator
export const canTranslateHere = () => Boolean(browserTranslator())

const translators = new Map<string, { translate(t: string): Promise<string> }>()
let detector: Awaited<ReturnType<BrowserDetector["create"]>> | null = null

/**
 * Translates with the browser's own translator, so the message never leaves the device.
 * Answers the text, or why not: "none" (no translator here), "same" (already your language),
 * "nopair" (this browser has no pack for the pair).
 */
export async function translateHere(text: string, partnerCountry: string | null, onDownload: () => void): Promise<{ out: string } | "none" | "same" | "nopair"> {
  const T = browserTranslator()
  if (!T) return "none"
  const ui = chatLang()
  const target = ui.startsWith("zh") ? "zh-Hant" : ui.split("-")[0]
  const sources: string[] = []
  const add = (l?: string) => l && l !== "und" && !sources.includes(l) && sources.push(l)
  const D = (self as unknown as { LanguageDetector?: BrowserDetector }).LanguageDetector
  if (D)
    try {
      detector ??= await D.create()
      for (const g of (await detector.detect(text)).slice(0, 4)) if (g.confidence >= 0.05) add(g.detectedLanguage.startsWith("zh") ? g.detectedLanguage : g.detectedLanguage.split("-")[0])
    } catch {
      /* detection is optional */
    }
  // Malay and Indonesian are often mistaken for each other: try both.
  if (sources.includes("ms")) add("id")
  if (sources.includes("id")) add("ms")
  add(partnerCountry ? COUNTRY_LANG[partnerCountry] : undefined)
  if (sources[0] === target) return "same"
  for (const src of sources) {
    if (src === target) continue
    const key = `${src}>${target}`
    let tr = translators.get(key)
    if (!tr) {
      try {
        const a = await T.availability({ sourceLanguage: src, targetLanguage: target })
        if (a === "unavailable") continue
        if (a !== "available") onDownload()
        tr = await T.create({ sourceLanguage: src, targetLanguage: target })
      } catch {
        continue
      }
      translators.set(key, tr)
    }
    try {
      return { out: await tr.translate(text) }
    } catch {
      continue
    }
  }
  return sources.length && sources.every((x) => x === target) ? "same" : "nopair"
}
