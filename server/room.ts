import { COLORS, dailyQuestionId, PASS_PROMPTS, REPORT_CATEGORIES } from "./catalog.ts"
import { config, features } from "./config.ts"
import { AppError, type Conn, type Req } from "./conn.ts"
import { recordDaily } from "./daily.ts"
import { addBlock, db } from "./db.ts"
import { REGISTRY } from "./games/index.ts"
import { other, type Seat } from "./games/types.ts"
import { SpamGuard } from "./moderation.ts"
import { linkQualified, recordVote } from "./returns.ts"
import { noteQuickExit, recordReport } from "./safety.ts"
import { caseNumber, hmac, id, openBox, rng, sign } from "./util.ts"

/** A P-256 public key, uncompressed (65 bytes), in base64. */
const PUBLIC_KEY = /^B[A-Za-z0-9+/]{86}=$/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
/** Room for the longest allowed message once locked: a salt, up to 8 bytes a character, and a check tag, in base64.
    It stays under the socket's 16 KB frame limit. */
const MAX_BOX = Math.ceil(((16 + config.limits.maxGraphemes * 8 + 16) * 4) / 3) + 4

/** Why a room closed, from the point of view of the person who did not cause it. */
export type EndReason = "left" | "skipped" | "timeout" | "idle" | "blocked" | "reported" | "revoked"

export interface SeatInfo {
  sid: string
  did: string
  topics: string[]
  /** Practice languages (empty unless the person chose practice). */
  speaks: string
  wants: string
  /** UI language base code. */
  lang: string
  cty: string | null
  /** What the person said they are, if they said. Never checked, never stored after the chat. */
  gender?: "" | "m" | "f"
  /** Who they asked to be paired with. Only people who stated their own gender can narrow this. */
  seeks?: "any" | "m" | "f"
  /** Games this person is up for (Play mode). Empty means any. */
  games?: string[]
}

export interface Receipt {
  r: string
  s: Seat
  d: string
  exp: number
}

interface GameRun {
  gameId: string
  type: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  state: any
  version: number
  started: number
}

export class Room {
  id = id()
  seats: [SeatInfo, SeatInfo]
  conns: [Conn | null, Conn | null] = [null, null]
  everConnected: [boolean, boolean] = [false, false]
  colors: [string, string]
  intent: "talk" | "play" | "practice"
  kind: "random" | "return"
  startedAt = Date.now()
  lastActivity = Date.now()
  seq = 0
  counts: [number, number] = [0, 0]
  spam: [SpamGuard, SpamGuard] = [new SpamGuard(), new SpamGuard()]
  question: { id: string; picks: [string | null, string | null]; reveal: [boolean, boolean]; state: "open" | "revealed" | "removed" } | null
  passedPrompt: string | null
  qualified = false
  returnUnlocked = false
  passId: string | null
  game: GameRun | null = null
  series: Record<string, [number, number]> = {}
  invite: { gameType: string; from: Seat; until: number } | null = null
  ended: { reason: EndReason; by: Seat | null; at: number } | null = null
  idleWarned = false
  graceTimers: [NodeJS.Timeout | null, NodeJS.Timeout | null] = [null, null]
  passPicks: [string | null, string | null] = [null, null]
  rated: [boolean, boolean] = [false, false]
  translateOk: [boolean, boolean] = [false, false]
  /** Each person's public key for this chat. The two browsers use them to agree on a secret the server never learns. */
  keys: [string | null, string | null] = [null, null]
  /** Play rooms open with a game instead of a question; this marks that it has been dealt. */
  opened = false
  r = rng()
  onEnd: (room: Room) => void

  constructor(a: SeatInfo, b: SeatInfo, intent: Room["intent"], opts: { passId?: string; onEnd: (r: Room) => void; passedPrompt?: string | null }) {
    this.seats = [a, b]
    this.intent = intent
    this.passId = opts.passId ?? null
    this.kind = this.passId ? "return" : "random"
    this.onEnd = opts.onEnd
    const c = [...COLORS].sort(() => this.r() - 0.5)
    this.colors = [c[0], c[1]]
    this.question = features.openers && !this.passId && intent !== "play" ? { id: dailyQuestionId(), picks: [null, null], reveal: [true, true], state: "open" } : null
    this.passedPrompt = opts.passedPrompt ?? null
  }

  /** Everything needed to carry this chat across a restart. No messages: they pass through locked and are never kept. */
  dump(): Record<string, unknown> {
    const { id, seats, everConnected, colors, intent, kind, startedAt, seq, counts, question, passedPrompt, qualified, returnUnlocked, passId, game, series, passPicks, rated, translateOk, opened, keys } = this
    return { id, seats, everConnected, colors, intent, kind, startedAt, seq, counts, question, passedPrompt, qualified, returnUnlocked, passId, game, series, passPicks, rated, translateOk, opened, keys }
  }

  /** Rebuilds a chat saved by dump(). Both people are away until their browsers reconnect. */
  static restore(d: Record<string, any>, onEnd: (r: Room) => void): Room {
    const room = new Room(d.seats[0], d.seats[1], d.intent, { passId: d.passId ?? undefined, onEnd, passedPrompt: d.passedPrompt })
    Object.assign(room, d)
    room.lastActivity = Date.now()
    for (const seat of [0, 1] as const) room.awaitReturn(seat, config.timing.reconnectGraceMs + 30_000)
    return room
  }

  /** The seat is empty: if nobody takes it in time, the chat ends as a lost connection. */
  awaitReturn(seat: Seat, ms: number) {
    if (this.graceTimers[seat]) clearTimeout(this.graceTimers[seat]!)
    this.graceTimers[seat] = setTimeout(() => {
      this.graceTimers[seat] = null
      if (!this.conns[seat]) this.end("timeout", seat)
    }, ms)
  }

  seatOf(sid: string, did?: string): Seat | null {
    if (this.seats[0].sid && this.seats[0].sid === sid) return 0
    if (this.seats[1].sid && this.seats[1].sid === sid) return 1
    // Meet-again rooms are bound to devices, so a fresh session on the same device can join.
    if (this.passId && did) {
      if (this.seats[0].did === did) return 0
      if (this.seats[1].did === did) return 1
    }
    return null
  }

  sharedInterest(): string | null {
    const [a, b] = this.seats
    return a.topics.find((x) => b.topics.includes(x)) ?? null
  }

  commonLanguage(): boolean {
    const [a, b] = this.seats
    return a.lang === b.lang
  }

  /* ── connections ─────────────────────────────────────────────── */

  attach(seat: Seat, c: Conn) {
    const resumed = this.everConnected[seat]
    const prev = this.conns[seat]
    if (prev && prev !== c) {
      prev.event("session.movedTab")
      prev.close(4001, "moved")
    }
    this.conns[seat] = c
    this.everConnected[seat] = true
    if (this.graceTimers[seat]) {
      clearTimeout(this.graceTimers[seat]!)
      this.graceTimers[seat] = null
      this.send(other(seat), "partner.back")
    }
    // Dealt before the welcome, so the second person to arrive finds the game already in it.
    this.openWithGame()
    c.event("room.welcome", this.welcome(seat, resumed))
  }

  /** Two people who both came to play get a game on the table the moment they are both here. */
  openWithGame() {
    if (this.intent !== "play" || this.opened || !features.games || !this.conns[0] || !this.conns[1]) return
    this.opened = true
    const playable = (g: string) => Boolean(REGISTRY[g]) && (!REGISTRY[g].language || this.commonLanguage())
    const [a, b] = this.seats.map((s) => (s.games ?? []).filter(playable))
    const shared = a.filter((g) => b.includes(g))
    // A game both picked, else one either picked, else any game that needs no shared language.
    const pool = shared.length ? shared : a.length || b.length ? [...a, ...b] : Object.keys(REGISTRY).filter((g) => !REGISTRY[g].language)
    this.startGame(pool[Math.floor(this.r() * pool.length)])
  }

  detach(seat: Seat, c: Conn) {
    if (this.conns[seat] !== c || this.ended) return
    this.conns[seat] = null
    this.send(other(seat), "partner.reconnecting")
    this.awaitReturn(seat, config.timing.reconnectGraceMs)
  }

  welcome(seat: Seat, resumed: boolean) {
    const p = other(seat)
    const q = this.question
    return {
      roomId: this.id,
      seat,
      kind: this.kind,
      partnerColor: this.colors[p],
      partnerConnected: Boolean(this.conns[p]) || !this.everConnected[p],
      resumed,
      seq: this.seq,
      startDate: new Date(this.startedAt).toISOString().slice(0, 10),
      sharedInterest: this.sharedInterest(),
      partnerCountry: this.seats[p].cty,
      partnerGender: this.seats[p].gender || null,
      partnerKey: this.keys[p],
      practice: this.intent === "practice",
      play: this.intent === "play",
      commonLanguage: this.commonLanguage(),
      question: q && q.state !== "removed" ? { id: q.id, state: q.state, mine: q.picks[seat], theirs: q.state === "revealed" && q.reveal[other(seat)] ? q.picks[other(seat)] : null } : null,
      passedPrompt: this.passedPrompt,
      game: this.game ? this.gameView(seat) : null,
      series: this.series,
      invite: this.invite ? { gameType: this.invite.gameType, fromMe: this.invite.from === seat, until: this.invite.until } : null,
      features: { games: features.games, returns: features.returns && !this.passId, remoteTranslation: features.remoteTranslation },
    }
  }

  send(seat: Seat, type: string, data: Record<string, unknown> = {}) {
    this.conns[seat]?.event(type, data)
  }

  both(type: string, data: Record<string, unknown> | ((s: Seat) => Record<string, unknown>) = {}) {
    for (const s of [0, 1] as Seat[]) this.send(s, type, typeof data === "function" ? data(s) : data)
  }

  /* ── requests ────────────────────────────────────────────────── */

  handle(seat: Seat, _c: Conn, req: Req) {
    if (this.ended) throw new AppError("ROOM_CLOSED")
    const p = (req.payload ?? {}) as Record<string, unknown>
    switch (req.type) {
      case "chat.send":
        return this.chat(seat, p.box)
      case "key.set":
        return this.setKey(seat, p.key)
      case "chat.typing":
        this.send(other(seat), "chat.typing", { on: Boolean(p.on) })
        return {}
      case "prompt.pick":
        return this.promptPick(seat, p)
      case "prompt.dismiss":
        if (this.question && this.question.state === "open") {
          this.question.state = "removed"
          this.both("prompt.removed")
        }
        return {}
      case "game.invite":
        return this.gameInvite(seat, p.gameType)
      case "game.cancelInvite":
        if (this.invite?.from === seat) {
          this.invite = null
          this.send(other(seat), "game.inviteCancelled")
        }
        return {}
      case "game.respond":
        return this.gameRespond(seat, p.accept === true)
      case "game.move":
        return this.gameMove(seat, p)
      case "game.end":
        return this.gameEnd(seat)
      case "return.vote":
        return this.vote(seat, p.tokenHash)
      case "translate.consent":
        this.translateOk[seat] = p.on === true
        return {}
      case "report.submit":
        return this.report(seat, p)
      case "room.block":
        addBlock(this.seats[seat].did, this.seats[other(seat)].did)
        this.endAfterReply("blocked", seat)
        return {}
      case "room.leave":
        this.endAfterReply("left", seat)
        return {}
      case "room.skip":
        this.endAfterReply("skipped", seat)
        return {}
      default:
        throw new AppError("UNKNOWN_TYPE")
    }
  }

  /* ── chat ────────────────────────────────────────────────────── */

  /** A browser announces its public key; the partner needs it to lock and open messages. */
  setKey(seat: Seat, key: unknown) {
    if (typeof key !== "string" || !PUBLIC_KEY.test(key)) throw new AppError("BAD_REQUEST")
    this.keys[seat] = key
    this.send(other(seat), "key.partner", { key })
    return {}
  }

  /** Passes one locked message to the partner. The server sees only scrambled bytes: it cannot read or check the words. */
  chat(seat: Seat, box: unknown) {
    if (typeof box !== "string" || box.length < 48 || !BASE64.test(box)) throw new AppError("BAD_REQUEST")
    if (box.length > MAX_BOX) throw new AppError("TOO_LONG", { reason: "too_long" })
    if (!this.spam[seat].check()) throw new AppError("CONTENT_HELD", { reason: "spam" })
    const at = Date.now()
    const seq = ++this.seq
    const messageId = id(9)
    const mac = this.seal(seq, seat, box)
    this.counts[seat]++
    this.lastActivity = at
    this.idleWarned = false
    // The sender already shows its own bubble; only the partner gets the event.
    this.send(other(seat), "chat.message", { messageId, seq, seat, box, mac, at })
    this.checkQualified()
    return { seq, mac }
  }

  /** A seal lets a report prove a locked message really passed through here, without the server keeping a transcript. */
  seal(seq: number, seat: Seat, box: string) {
    return hmac(`${this.id}|${seq}|${seat}|${box}`)
  }

  checkQualified() {
    const total = this.counts[0] + this.counts[1]
    if (!this.qualified && total >= config.room.qualifyMessages && this.counts.every((n) => n >= config.room.qualifyPerSeat)) {
      this.qualified = true
      this.both("room.qualified")
      if (this.passId) linkQualified(this.passId)
    }
    this.checkReturnUnlock()
  }

  checkReturnUnlock() {
    if (!features.returns || this.returnUnlocked || this.passId) return
    if (this.qualified && Date.now() - this.startedAt >= config.timing.returnUnlockMs) {
      this.returnUnlocked = true
      this.both("return.unlocked")
    }
  }

  /* ── opener question ─────────────────────────────────────────── */

  promptPick(seat: Seat, p: Record<string, unknown>) {
    const q = this.question
    if (!q || q.state !== "open" || p.questionId !== q.id) throw new AppError("BAD_REQUEST")
    if (p.choice !== "a" && p.choice !== "b") throw new AppError("BAD_REQUEST")
    if (q.picks[seat]) throw new AppError("GAME_LOCKED")
    q.picks[seat] = p.choice
    // An answer given in a chat counts toward today's totals too.
    recordDaily(this.seats[seat].did, p.choice)
    q.reveal[seat] = p.reveal !== false
    if (q.picks[0] && q.picks[1]) {
      q.state = "revealed"
      // An answer the other person chose to keep private is never sent.
      this.both("prompt.revealed", (s) => ({ mine: q.picks[s], theirs: q.reveal[other(s)] ? q.picks[other(s)] : null }))
    } else this.send(other(seat), "prompt.partnerReady")
    return {}
  }

  /* ── games ───────────────────────────────────────────────────── */

  gameView(seat: Seat) {
    if (!this.game) return null
    const def = REGISTRY[this.game.type]
    const o = def.outcome(this.game.state)
    return {
      type: this.game.type,
      gameId: this.game.gameId,
      roundId: def.round ? def.round(this.game.state) : 0,
      version: this.game.version,
      done: o.done,
      seat,
      outcome: o.done ? { done: true, coop: o.coop, score: o.score, winner: o.winner } : undefined,
      view: def.view(this.game.state, seat),
    }
  }

  snapshot(seat: Seat) {
    const g = this.gameView(seat)
    return g ? { version: g.version, roundId: g.roundId, done: g.done, outcome: g.outcome, view: g.view } : undefined
  }

  pushGame(started = false) {
    if (!this.game) return
    this.both("game.state", (s) => ({ game: this.gameView(s), series: this.series, started }))
  }

  gameInvite(seat: Seat, gameType: unknown) {
    if (!features.games) throw new AppError("FEATURE_DISABLED")
    if (typeof gameType !== "string" || !REGISTRY[gameType]) throw new AppError("BAD_REQUEST")
    if (this.game && !REGISTRY[this.game.type].outcome(this.game.state).done) throw new AppError("GAME_ACTIVE")
    if (REGISTRY[gameType].language && !this.commonLanguage() && this.intent !== "practice") throw new AppError("GAME_LANGUAGE")
    const inv = this.invite
    // Both asked for the same game at once: just start it.
    if (inv && inv.until > Date.now() && inv.from !== seat && inv.gameType === gameType) {
      this.startGame(gameType)
      return { until: Date.now() }
    }
    this.invite = { gameType, from: seat, until: Date.now() + config.timing.inviteMs }
    this.send(other(seat), "game.invited", { gameType, until: this.invite.until })
    return { until: this.invite.until }
  }

  gameRespond(seat: Seat, accept: boolean) {
    const inv = this.invite
    if (!inv || inv.from === seat || inv.until < Date.now()) throw new AppError("NO_INVITE")
    this.invite = null
    if (!accept) {
      this.send(inv.from, "game.declined")
      return {}
    }
    this.startGame(inv.gameType)
    return {}
  }

  startGame(type: string) {
    this.invite = null
    const first: Seat = this.r() < 0.5 ? 0 : 1
    this.game = { gameId: id(8), type, state: REGISTRY[type].init(this.r, first), version: 1, started: Date.now() }
    this.lastActivity = Date.now()
    this.pushGame(true)
  }

  gameMove(seat: Seat, p: Record<string, unknown>) {
    const g = this.game
    if (!g || p.gameId !== g.gameId) throw new AppError("STALE_VERSION", { snapshot: this.snapshot(seat) })
    const def = REGISTRY[g.type]
    const roundId = def.round ? def.round(g.state) : 0
    // Two players often act at the same moment. A move made against an older version of the same
    // round is still checked against the current state (turn, locks), so it is accepted instead of
    // being dropped; only a move from another round, or from a version that never existed, is stale.
    const v = p.expectedVersion
    if (typeof v !== "number" || v > g.version || (p.roundId !== undefined && p.roundId !== roundId)) {
      throw new AppError("STALE_VERSION", { snapshot: this.snapshot(seat) })
    }
    const before = def.outcome(g.state).done
    if (before) throw new AppError("GAME_OVER", { snapshot: this.snapshot(seat) })
    const err = def.move(g.state, seat, p.move, this.r)
    if (err) throw new AppError(err, { snapshot: this.snapshot(seat) })
    g.version++
    this.lastActivity = Date.now()
    this.idleWarned = false
    const o = def.outcome(g.state)
    if (o.done && o.winner !== undefined && o.winner !== null) {
      const sr = (this.series[g.type] ??= [0, 0])
      sr[o.winner]++
    }
    this.pushGame()
    return {}
  }

  gameEnd(seat: Seat) {
    const g = this.game
    if (!g) return {}
    const done = REGISTRY[g.type].outcome(g.state).done
    this.both("game.ended", (s) => {
      const view = this.gameView(s)!
      return { game: done ? view : { ...view, done: true, outcome: undefined }, by: s === seat ? "me" : "partner" }
    })
    if (!done) this.game = null
    return {}
  }

  /* ── meet again ──────────────────────────────────────────────── */

  vote(seat: Seat, tokenHash: unknown) {
    if (!this.returnUnlocked) throw new AppError("NOT_READY")
    recordVote(this, seat, "pass", tokenHash)
    return {}
  }

  /* ── safety ──────────────────────────────────────────────────── */

  report(seat: Seat, p: Record<string, unknown>) {
    const category = String(p.category ?? "")
    if (!REPORT_CATEGORIES.includes(category)) throw new AppError("BAD_REQUEST")
    const picked = Array.isArray(p.evidence) ? p.evidence.slice(0, 5) : []
    const messages: { seq: number; from: "reporter" | "reported"; text: string; at: number }[] = []
    for (const raw of picked) {
      const m = (raw ?? {}) as { seq?: unknown; seat?: unknown; box?: unknown; mac?: unknown; key?: unknown }
      if (typeof m.seq !== "number" || (m.seat !== 0 && m.seat !== 1) || typeof m.box !== "string" || typeof m.mac !== "string" || typeof m.key !== "string") continue
      // Only messages that really passed through this room count as evidence.
      if (this.seal(m.seq, m.seat, m.box) !== m.mac) continue
      // The reporter hands over the key of each message they chose, and of no other. That is the only way the server ever reads one.
      const text = openBox(m.box, m.key)
      if (text === null) continue
      messages.push({ seq: m.seq, from: m.seat === seat ? "reporter" : "reported", text: text.slice(0, 4000), at: Date.now() })
    }
    const note = typeof p.note === "string" ? p.note.slice(0, 1000) : ""
    const caseReceipt = caseNumber()
    recordReport({ caseId: caseReceipt, roomId: this.id, reporter: this.seats[seat].did, reported: this.seats[other(seat)].did, category, note, messages })
    addBlock(this.seats[seat].did, this.seats[other(seat)].did)
    this.endAfterReply("reported", seat)
    return { caseReceipt }
  }

  /** Report filed from the end screen, after the chat closed. No messages are attached. */
  lateReport(seat: Seat, category: string) {
    if (!REPORT_CATEGORIES.includes(category)) throw new AppError("BAD_REQUEST")
    const caseReceipt = caseNumber()
    recordReport({ caseId: caseReceipt, roomId: this.id, reporter: this.seats[seat].did, reported: this.seats[other(seat)].did, category, note: "", messages: [] })
    addBlock(this.seats[seat].did, this.seats[other(seat)].did)
    return { caseReceipt }
  }

  rate(seat: Seat, up: boolean) {
    if (this.rated[seat]) return
    this.rated[seat] = true
    db.prepare("INSERT OR IGNORE INTO rating (room_id, device, value, created_at) VALUES (?, ?, ?, ?)").run(this.id, this.seats[seat].did, up ? 1 : -1, Date.now())
  }

  /* ── lifecycle ───────────────────────────────────────────────── */

  tick(t = Date.now()) {
    if (this.ended) return
    this.checkReturnUnlock()
    if (this.invite && this.invite.until < t) {
      const inv = this.invite
      this.invite = null
      this.send(inv.from, "game.declined")
      this.send(other(inv.from), "game.inviteCancelled")
    }
    const quiet = t - this.lastActivity
    if (!this.idleWarned && quiet >= config.timing.idleWarnMs) {
      this.idleWarned = true
      this.both("room.idleWarning")
    }
    if (quiet >= config.timing.idleWarnMs + config.timing.idleCloseMs) this.end("idle", null)
  }

  receipt(seat: Seat): string {
    const r: Receipt = { r: this.id, s: seat, d: this.seats[seat].did, exp: (this.ended?.at ?? Date.now()) + config.timing.receiptMs }
    return sign(r)
  }

  /** The end message for one seat: `self_*` for whoever caused it, the plain reason for the other. */
  endedFor(seat: Seat) {
    const e = this.ended!
    const shared = e.reason === "idle" || e.reason === "revoked" || e.by === null
    const reason = shared ? e.reason : e.by === seat ? `self_${e.reason === "skipped" ? "skipped" : e.reason}` : e.reason
    return {
      reason,
      closeReceipt: this.receipt(seat),
      qualified: this.qualified,
      eligible: this.returnUnlocked,
      kind: this.kind,
    }
  }

  /** The request that closes the room is answered first (the client needs its reply, e.g. the case number), then the room ends. */
  endAfterReply(reason: EndReason, by: Seat) {
    setImmediate(() => this.end(reason, by))
  }

  end(reason: EndReason, by: Seat | null) {
    if (this.ended) return
    this.ended = { reason, by, at: Date.now() }
    for (const t of this.graceTimers) if (t) clearTimeout(t)
    if (by !== null && (reason === "left" || reason === "skipped") && Date.now() - this.startedAt < config.timing.quickExitMs) {
      noteQuickExit(this.seats[by].did)
    }
    for (const s of [0, 1] as Seat[]) this.send(s, "room.ended", this.endedFor(s))
    setTimeout(() => {
      for (const c of this.conns) c?.close(1000, "ended")
    }, 250)
    this.onEnd(this)
  }

  /** After the chat each side may suggest a prompt for a future pair. If both pick the same, it is passed on. */
  passOn(seat: Seat, promptId: unknown) {
    if (!features.passItOn || typeof promptId !== "string" || !PASS_PROMPTS.includes(promptId)) throw new AppError("BAD_REQUEST")
    if (!this.qualified) throw new AppError("NOT_READY")
    if (this.passPicks[seat]) return
    this.passPicks[seat] = promptId
    const [a, b] = this.passPicks
    if (a && b && a === b) db.prepare("INSERT INTO pass_on (prompt_id, created_at) VALUES (?, ?)").run(a, Date.now())
  }
}

/** Takes the oldest prompt passed on by an earlier pair, if any. */
export function takePassedPrompt(): string | null {
  const row = db.prepare("SELECT rowid, prompt_id FROM pass_on ORDER BY created_at LIMIT 1").get() as { rowid: number; prompt_id: string } | undefined
  if (!row) return null
  db.prepare("DELETE FROM pass_on WHERE rowid = ?").run(row.rowid)
  return row.prompt_id
}
