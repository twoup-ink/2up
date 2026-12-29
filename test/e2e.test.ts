import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { createServer, request } from "node:http"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"

import WebSocket from "ws"

// The browser's own encryption and message rules, run here exactly as a browser runs them.
import { checkMessage } from "../server/filter.ts"
import { lock, myKeys, type MyKeys, shared, type Shared, unlock } from "../web/src/e2e.ts"

/* End to end over the same wire contract the browser client speaks:
   cookie session, {v,type,requestId,payload} frames, replies by requestId, flat events. */

const PORT = 3900 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}`
let proc: ReturnType<typeof spawn>
/** A stand-in translation service: answers every text with "[to] text". */
const fakeTranslate = createServer((req, res) => {
  let raw = ""
  req.on("data", (c) => (raw += c))
  req.on("end", () => {
    const b = JSON.parse(raw)
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify({ translatedText: `[${b.target}] ${b.q}` }))
  })
})

let dataDir = ""
/** Starts the engine on the test data folder and waits until it answers. */
async function boot() {
  proc = spawn(process.execPath, ["--experimental-strip-types", "server/index.ts"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, FAST_TIMERS: "1", ADMIN_TOKEN: "t0ken", SESSION_RATE: "500", TURNSTILE_SECRET: "", TRANSLATE_URL: `http://127.0.0.1:${PORT + 100}/translate`, SOCKETS_PER_IP: "200" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/v1/status`)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error("server did not start")
}

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "un-e2e-"))
  await new Promise<void>((r) => fakeTranslate.listen(PORT + 100, "127.0.0.1", r))
  await boot()
})
after(() => {
  proc?.kill()
  fakeTranslate.close()
})

/** One browser: a cookie jar plus fetch. */
class Person {
  jar = new Map<string, string>()
  bk: string
  constructor(name: string) {
    this.bk = (name + "_" + randomBytes(16).toString("base64url")).slice(0, 40)
  }
  async api(path: string, body?: unknown): Promise<Record<string, any> & { http: number }> {
    const r = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(";")
      const i = kv.indexOf("=")
      this.jar.set(kv.slice(0, i), kv.slice(i + 1))
    }
    return { ...((await r.json()) as Record<string, any>), http: r.status }
  }
  async enter(lang = "en") {
    const s = await this.api("/v1/session", { declared: true, bk: this.bk, idem: randomBytes(6).toString("hex"), turnstile: null, shareCountry: false, lang })
    assert.equal(s.ok, true, JSON.stringify(s))
    return this
  }
  async ticket(body: Record<string, unknown>) {
    const t = await this.api("/v1/ws-ticket", body)
    assert.equal(t.ok, true, JSON.stringify(t))
    return t.ticket as string
  }
}

class Client {
  ws!: WebSocket
  events: any[] = []
  waiters: { type: string; fn: (e: any) => void }[] = []
  pending = new Map<string, (v: any) => void>()
  n = 0
  closeCode = 0
  open(path: string, ticket: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}${path}?ticket=${encodeURIComponent(ticket)}`)
    this.ws.on("message", (d) => {
      const m = JSON.parse(String(d))
      if (m.replyTo !== undefined) return this.pending.get(m.replyTo)?.(m)
      this.events.push(m)
      const w = this.waiters.findIndex((x) => x.type === m.type)
      if (w >= 0) this.waiters.splice(w, 1)[0].fn(m)
    })
    this.ws.on("close", (code) => (this.closeCode = code))
    return new Promise<void>((res, rej) => {
      this.ws.once("open", () => res())
      this.ws.once("error", rej)
    })
  }
  req(type: string, payload: unknown = {}) {
    const requestId = `r${++this.n}`
    this.ws.send(JSON.stringify({ v: 1, type, requestId, payload }))
    return new Promise<any>((res) => this.pending.set(requestId, res))
  }
  raw(m: unknown) {
    this.ws.send(JSON.stringify(m))
  }
  next(type: string, ms = 4000): Promise<any> {
    const i = this.events.findIndex((e) => e.type === type)
    if (i >= 0) return Promise.resolve(this.events.splice(i, 1)[0])
    return new Promise((res, rej) => {
      const w = { type, fn: (e: any) => (clearTimeout(t), this.events.splice(this.events.indexOf(e), 1), res(e)) }
      const t = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1)
        rej(new Error(`timeout waiting ${type}`))
      }, ms)
      this.waiters.push(w)
    })
  }
  close() {
    this.ws?.close()
  }
  keys!: MyKeys
  sh!: Shared
  /** Locks a message the way the browser does and sends only the locked box. */
  async say(text: string) {
    const l = await lock(this.sh.secret, text)
    return { ...(await this.req("chat.send", { box: l.box })), box: l.box, key: l.key }
  }
  /** Opens a chat.message event with the shared secret. */
  async read(e: any) {
    return unlock(this.sh.secret, e.box)
  }
}

/** Both sides announce a public key through the server and work out the same secret from it. */
async function secure(A: Client, B: Client, roomId: string) {
  A.keys = await myKeys(roomId + "a")
  B.keys = await myKeys(roomId + "b")
  assert.equal((await A.req("key.set", { key: A.keys.pub })).ok, true)
  assert.equal((await B.req("key.set", { key: B.keys.pub })).ok, true)
  assert.equal((await B.next("key.partner")).key, A.keys.pub)
  assert.equal((await A.next("key.partner")).key, B.keys.pub)
  A.sh = await shared(A.keys, B.keys.pub)
  B.sh = await shared(B.keys, A.keys.pub)
  assert.equal(A.sh.code, B.sh.code, "both screens show the same safety code")
}

const joinBody = (extra: Record<string, unknown> = {}) => ({ topics: ["gaming"], intent: "talk", speaks: "en", wants: "", keepArrival: false, ...extra })

async function search(p: Person, extra: Record<string, unknown> = {}) {
  const c = new Client()
  await c.open("/ws/search", await p.ticket({ purpose: "search", region: "global" }))
  const r = await c.req("queue.join", joinBody(extra))
  assert.equal(r.ok, true, JSON.stringify(r))
  return c
}

/** Search → reserved → ack → matched → room socket → welcome, for two people. */
async function matchPair(a: Person, b: Person, joinA: Record<string, unknown> = {}, joinB: Record<string, unknown> = {}) {
  const ca = await search(a, joinA)
  const cb = await search(b, joinB)
  const ra = await ca.next("reserved"), rb = await cb.next("reserved")
  assert.equal(ra.reservationId, rb.reservationId)
  await ca.req("match.ack", { reservationId: ra.reservationId })
  await cb.req("match.ack", { reservationId: rb.reservationId })
  const ma = await ca.next("matched"), mb = await cb.next("matched")
  assert.equal(ma.roomId, mb.roomId)
  ca.close(); cb.close()
  const A = new Client(), B = new Client()
  await A.open(`/ws/room/${ma.roomId}`, ma.roomTicket)
  await B.open(`/ws/room/${mb.roomId}`, mb.roomTicket)
  const wa = await A.next("room.welcome"), wb = await B.next("room.welcome")
  await secure(A, B, ma.roomId)
  return { A, B, roomId: ma.roomId as string, wa, wb }
}

const WORDS = ["river", "lantern", "orbit", "maple", "cobalt", "violin", "harbor", "pepper", "glacier", "meadow", "comet", "saffron"]
const line = () => Array.from({ length: 4 }, () => WORDS[Math.floor(Math.random() * WORDS.length)]).join(" ") + " " + randomBytes(3).toString("hex")

/** Ten messages, five each: enough to qualify, under the burst limit of six per seat in four seconds. */
async function chatUntilQualified(A: Client, B: Client) {
  for (let i = 0; i < 5; i++) {
    const x = await A.say(line())
    assert.equal(x.ok, true, JSON.stringify(x))
    const y = await B.say(line())
    assert.equal(y.ok, true, JSON.stringify(y))
  }
  await A.next("room.qualified")
  await B.next("room.qualified")
}

const tokenPair = () => {
  const token = randomBytes(32).toString("base64url")
  return { token, tokenHash: createHash("sha256").update(token).digest("base64url") }
}

test("entry: age gate, device key, cookie session, bootstrap", async () => {
  const p = new Person("gate")
  const no = await p.api("/v1/session", { declared: false, bk: p.bk, idem: "1", lang: "en" })
  assert.equal(no.error.code, "AGE_CHECK_REQUIRED")
  assert.equal((await p.api("/v1/session", { declared: true, bk: "short", idem: "2" })).error.code, "BAD_REQUEST")
  const boot0 = await p.api("/v1/bootstrap")
  assert.equal(boot0.session, null)
  await p.enter()
  const boot = await p.api("/v1/bootstrap")
  assert.ok(boot.session.exp > Date.now())
  assert.equal(boot.ageCached, true)
  assert.match(boot.dailyQuestion, /^dq[1-7]$/)
  assert.equal(boot.passPrompts.length, 3)
  assert.equal(typeof boot.limits.communityHours, "number")
  assert.equal(typeof boot.token, "object")
  // the age answer is remembered: a second session needs no declaration
  assert.equal((await p.api("/v1/session", { bk: p.bk, idem: "3", lang: "en" })).ok, true)
  assert.equal((await p.api("/v1/active-room")).roomId, null)
})

test("match, sealed chat, held messages, opener, qualify, meet again, return room, contact", async () => {
  const a = await new Person("alice").enter(), b = await new Person("bob").enter()
  const { A, B, roomId, wa, wb } = await matchPair(a, b)
  assert.equal(wa.sharedInterest, "gaming")
  assert.equal(wa.seat + wb.seat, 1)
  assert.equal(wa.kind, "random")
  assert.equal((await a.api("/v1/active-room")).roomId, roomId)

  // ping is answered outside the request flow
  A.raw({ type: "ping" })
  await A.next("pong")

  // the rules run in the browser, before a message is locked and again after it is opened
  for (const [text, reason] of [
    ["go to example.com", "link"],
    ["send me 0x52908400098527886E0F7030069857D2E4169EE7", "wallet"],
    ["hi‮there", "control"],
    ["x".repeat(1001), "too_long"],
  ]) {
    const r = checkMessage(text)
    assert.equal(r.ok, false)
    assert.equal(r.reason, reason, text)
  }
  // the server takes locked boxes only: plain words are refused, and so is a box too big to be one message
  assert.equal((await A.req("chat.send", { text: "plain words" })).error.code, "BAD_REQUEST")
  assert.equal((await A.req("chat.send", { box: "plain words, not base64 at all, long enough to pass the size check" })).error.code, "BAD_REQUEST")
  assert.equal((await A.req("chat.send", { box: "A".repeat(12_000) })).error.reason, "too_long")
  assert.equal(checkMessage("my insta is @someone").contact, true)
  const ig = await A.say("my insta is @someone")
  assert.equal(ig.ok, true, JSON.stringify(ig))
  const got = await B.next("chat.message")
  // what crossed the server is the locked box and nothing readable
  assert.equal(got.text, undefined)
  assert.equal(got.box, ig.box)
  assert.equal(JSON.stringify(got).includes("insta"), false)
  assert.equal(Buffer.from(got.box, "base64").toString("latin1").includes("insta"), false)
  assert.equal((await B.read(got))?.text, "my insta is @someone")
  assert.equal(got.mac, ig.result.mac)
  assert.equal(A.events.some((e) => e.type === "chat.message"), false, "sender gets no echo")

  // opener: both pick, then both see each other's answer
  const qid = wa.question.id
  assert.equal((await A.req("prompt.pick", { questionId: qid, choice: "a", reveal: true })).ok, true)
  await B.next("prompt.partnerReady")
  await B.req("prompt.pick", { questionId: qid, choice: "b", reveal: true })
  const rev = await A.next("prompt.revealed")
  assert.deepEqual([rev.mine, rev.theirs], ["a", "b"])

  // typing goes raw, without a request id
  B.raw({ type: "chat.typing", payload: { on: true } })
  assert.equal((await A.next("chat.typing")).on, true)

  await chatUntilQualified(A, B)
  await A.next("return.unlocked")
  const ta = tokenPair(), tb = tokenPair()
  assert.equal((await A.req("return.vote", { tokenHash: ta.tokenHash })).ok, true)
  assert.equal((await B.req("return.vote", { tokenHash: tb.tokenHash })).ok, true)

  // leave: the leaver sees self_left, the partner sees left
  await A.req("room.leave", {})
  const ea = await A.next("room.ended"), eb = await B.next("room.ended")
  assert.equal(ea.reason, "self_left")
  assert.equal(eb.reason, "left")
  assert.equal(ea.qualified, true)
  A.close(); B.close()

  // after the chat: rating and pass-it-on work with the close receipt
  assert.equal((await a.api("/v1/rate", { receipt: ea.closeReceipt, up: true })).ok, true)
  assert.equal((await a.api("/v1/passiton/pick", { receipt: ea.closeReceipt, promptId: "pp4" })).ok, true)
  assert.equal((await b.api("/v1/passiton/pick", { receipt: eb.closeReceipt, promptId: "pp4" })).ok, true)
  assert.equal((await a.api("/v1/rate", { receipt: "forged", up: true })).http, 404)

  // both voted: each inbox now holds a pass
  const ia = await a.api("/v1/returns/inbox", { items: [{ token: ta.token, presenceOn: true }], present: true })
  const ib = await b.api("/v1/returns/inbox", { items: [{ token: tb.token, presenceOn: true }], present: true })
  assert.equal(ia.items[0].kind, "pass")
  assert.equal(ib.items[0].kind, "pass")
  // a was seen polling just before b, so b sees a online
  assert.equal(ib.items[0].partnerOnline, true)

  // invite, the other side sees it, accepts, and both land in the same return room
  const inv = await a.api("/v1/returns/invite", { token: ta.token, mode: "live" })
  assert.equal(inv.ok, true, JSON.stringify(inv))
  assert.equal((await a.api("/v1/returns/invite", { token: ta.token, mode: "live" })).error.code, "RATE_LIMITED")
  const box = await b.api("/v1/returns/inbox", { items: [{ token: tb.token }], present: true })
  const incoming = box.items[0].invitations.find((i: any) => !i.fromMe)
  assert.ok(incoming)
  const acc = await b.api("/v1/returns/respond", { token: tb.token, inviteId: incoming.inviteId, accept: true })
  assert.ok(acc.roomId, JSON.stringify(acc))
  assert.equal((await a.api("/v1/active-room")).roomId, acc.roomId)
  const RA = new Client(), RB = new Client()
  await RA.open(`/ws/room/${acc.roomId}`, await a.ticket({ purpose: "room", roomId: acc.roomId }))
  await RB.open(`/ws/room/${acc.roomId}`, await b.ticket({ purpose: "room", roomId: acc.roomId }))
  assert.equal((await RA.next("room.welcome")).kind, "return")
  await RB.next("room.welcome")
  // A return chat is a new room: new keys, a new secret.
  await secure(RA, RB, acc.roomId)
  await chatUntilQualified(RA, RB)
  await RB.req("room.leave", {})
  const ra = await RA.next("room.ended"), rb = await RB.next("room.ended")
  RA.close(); RB.close()

  // saving as a contact turns the 7-day pass into a contact once both choose it
  const ca = tokenPair(), cb = tokenPair()
  assert.equal((await a.api("/v1/returns/contact", { receipt: ra.closeReceipt, tokenHash: ca.tokenHash })).ok, true)
  assert.equal((await b.api("/v1/returns/contact", { receipt: rb.closeReceipt, tokenHash: cb.tokenHash })).ok, true)
  const after = await a.api("/v1/returns/inbox", { items: [{ token: ta.token }, { token: ca.token }], present: false })
  assert.equal(after.items.find((x: any) => x.i === 0).state, "converted")
  const contact = after.items.find((x: any) => x.i === 1)
  assert.equal(contact.kind, "contact")
  assert.ok(contact.expiresAt - Date.now() > 300 * 86_400_000)

  // a suggested time: out-of-range times are refused; accepting agrees the time and opens no room
  assert.equal((await b.api("/v1/returns/invite", { token: cb.token, mode: "window", windowStart: Date.now() + 60_000 })).error.code, "BAD_TIME")
  const when = Date.now() + 3 * 3600_000
  assert.equal((await b.api("/v1/returns/invite", { token: cb.token, mode: "window", windowStart: when })).ok, true)
  const sbox = await a.api("/v1/returns/inbox", { items: [{ token: ca.token }], present: false })
  const sug = sbox.items[0].invitations.find((i: any) => !i.fromMe && i.mode === "window")
  assert.equal(sug.windowStart, when)
  const agreed = await a.api("/v1/returns/respond", { token: ca.token, inviteId: sug.inviteId, accept: true })
  assert.equal(agreed.ok, true)
  assert.equal(agreed.roomId, undefined)
  const bbox = await b.api("/v1/returns/inbox", { items: [{ token: cb.token }], present: false })
  assert.equal(bbox.items[0].invitations.find((i: any) => i.inviteId === sug.inviteId).state, "agreed")

  // revoking with block ends the link for both
  assert.equal((await a.api("/v1/returns/revoke", { token: ca.token, block: true })).ok, true)
  const gone = await b.api("/v1/returns/inbox", { items: [{ token: cb.token }], present: false })
  assert.equal(gone.items[0].kind, "none")
})

test("games: invite, decline, accept, versioned moves, stale moves, win and series", async () => {
  const a = await new Person("carol").enter(), b = await new Person("dave").enter()
  const { A, B, wa } = await matchPair(a, b)
  assert.equal(wa.features.games, true)
  assert.equal((await A.req("game.invite", { gameType: "G01" })).ok, true)
  await B.next("game.invited")
  await B.req("game.respond", { accept: false })
  await A.next("game.declined")
  await A.req("game.invite", { gameType: "G01" })
  await B.next("game.invited")
  await B.req("game.respond", { accept: true })
  const sa = await A.next("game.state")
  const sb = await B.next("game.state")
  assert.equal(sa.started, true)
  const P = sa.game.view.turn === sa.game.seat ? A : B
  const Q = P === A ? B : A
  const states = new Map<Client, any>([[A, sa], [B, sb]])
  async function move(who: Client, cell: number) {
    const g = states.get(who).game
    const r = await who.req("game.move", { gameId: g.gameId, roundId: g.roundId, expectedVersion: g.version, move: { cell } })
    assert.equal(r.ok, true, JSON.stringify(r))
    states.set(A, await A.next("game.state"))
    states.set(B, await B.next("game.state"))
  }
  await move(P, 0)
  // a move from the wrong player is refused
  const g = states.get(Q).game
  const wrong = await Q.req("game.move", { gameId: g.gameId, roundId: g.roundId, expectedVersion: g.version, move: { cell: 0 } })
  assert.equal(wrong.ok, false)
  // a move made against a version that does not exist yet is stale and carries a snapshot
  const stale = await P.req("game.move", { gameId: g.gameId, roundId: g.roundId, expectedVersion: g.version + 5, move: { cell: 8 } })
  assert.equal(stale.error.code, "STALE_VERSION")
  // the snapshot is merged into the client's game object, so it carries the current version and view
  assert.equal(stale.error.snapshot.version, g.version)
  assert.ok(stale.error.snapshot.view)
  await move(Q, 3)
  await move(P, 1)
  await move(Q, 4)
  await move(P, 2)
  const end = states.get(P)
  assert.equal(end.game.done, true)
  assert.equal(end.game.outcome.winner, end.game.seat)
  assert.equal(end.series.G01[end.game.seat], 1)
  A.close(); B.close()
})

test("report: only sealed messages count, the pair is blocked, the case can be followed and appealed", async () => {
  const a = await new Person("erin").enter(), b = await new Person("frank").enter()
  const { A, B } = await matchPair(a, b)
  await B.say("you are awful")
  await B.say("and so is your taste")
  const m = await A.next("chat.message"), unpicked = await A.next("chat.message")
  const opened = await A.read(m)
  assert.equal(opened?.text, "you are awful")
  // One real message with its own key, the same box with a made-up key, and a second message with the first one's key:
  // only the first can be opened. A message's key opens that message alone.
  const evidence = [
    { seq: m.seq, seat: m.seat, box: m.box, mac: m.mac, key: opened!.key },
    { seq: m.seq, seat: m.seat, box: m.box, mac: m.mac, key: randomBytes(44).toString("base64") },
    { seq: unpicked.seq, seat: unpicked.seat, box: unpicked.box, mac: unpicked.mac, key: opened!.key },
  ]
  const r = await A.req("report.submit", { category: "abuse", note: "rude", evidence })
  assert.equal(r.ok, true, JSON.stringify(r))
  const caseReceipt = r.result.caseReceipt as string
  assert.match(caseReceipt, /^[A-Za-z0-9_-]{10,40}$/)
  // The moderator's queue holds exactly the one message whose key was handed over, now readable.
  const queue = (await (await fetch(`${BASE}/admin/api/reports?status=all`, { headers: { authorization: "Bearer t0ken" } })).json()) as { reports: Record<string, unknown>[] }
  const filed = JSON.stringify(queue.reports.find((x) => x.case_id === caseReceipt || x.caseId === caseReceipt || x.id === caseReceipt))
  assert.ok(filed.includes("you are awful"), filed)
  assert.equal(filed.includes("taste"), false)
  assert.equal(filed.split("you are awful").length, 2, "attached once")
  assert.equal((await A.next("room.ended")).reason, "self_reported")
  assert.equal((await B.next("room.ended")).reason, "reported")
  A.close(); B.close()

  const c = await a.api(`/v1/case/${caseReceipt}`)
  assert.equal(c.case.state, "received")
  assert.equal(c.case.category, "abuse")
  assert.deepEqual(c.case.appeals, [])
  // an appeal is only possible once the case has been looked at
  assert.equal((await a.api(`/v1/case/${caseReceipt}/appeal`, { note: "please" })).http, 404)
  await fetch(`${BASE}/admin/api/reports/state`, {
    method: "POST",
    headers: { authorization: "Bearer t0ken", "content-type": "application/json" },
    body: JSON.stringify({ caseId: caseReceipt, state: "closed" }),
  })
  assert.equal((await a.api(`/v1/case/${caseReceipt}/appeal`, { note: "please" })).ok, true)
  const c2 = await a.api(`/v1/case/${caseReceipt}`)
  assert.equal(c2.case.state, "in_review")
  assert.equal(c2.case.appeals.length, 1)
  assert.equal((await a.api("/v1/case/nope")).http, 404)

  // a blocked pair is never matched again
  const ca = await search(a), cb = await search(b)
  await assert.rejects(ca.next("reserved", 2500))
  ca.close(); cb.close()
})

test("language practice pairs only mirror images", async () => {
  const a = await new Person("gina").enter(), b = await new Person("hugo").enter(), c = await new Person("ivan").enter()
  const ca = await search(a, { intent: "practice", speaks: "id", wants: "ja", topics: [] })
  const cb = await search(b, { intent: "practice", speaks: "fr", wants: "id", topics: [] })
  await assert.rejects(ca.next("reserved", 1500))
  const cc = await search(c, { intent: "practice", speaks: "ja", wants: "id", topics: [] })
  const f = await ca.next("reserved")
  assert.equal((await cc.next("reserved")).reservationId, f.reservationId)
  ca.close(); cb.close(); cc.close()
})

test("a partner who leaves while held frees the other at once with queued", async () => {
  const a = await new Person("kira").enter(), b = await new Person("leo").enter()
  const ca = await search(a, { topics: ["cooking"] })
  const cb = await search(b, { topics: ["cooking"] })
  await ca.next("reserved"); await cb.next("reserved")
  cb.close()
  await ca.next("queued", 1500)
  ca.close()
})

test("pass-it-on prompts stay the same across reloads", async () => {
  const a = await new Person("mona").enter()
  const one = await a.api("/v1/bootstrap"), two = await a.api("/v1/bootstrap")
  assert.equal(one.passPrompts.length, 3)
  assert.deepEqual(one.passPrompts, two.passPrompts)
})

test("only one tab per session: the older one is moved", async () => {
  const a = await new Person("jules").enter()
  const one = new Client(), two = new Client()
  await one.open("/ws/search", await a.ticket({ purpose: "search", region: "global" }))
  await two.open("/ws/search", await a.ticket({ purpose: "search", region: "global" }))
  await one.next("session.movedTab")
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(one.closeCode, 4001)
  two.close()
})

test("community api shapes", async () => {
  const p = new Person("c")
  const tok = await p.api("/community/api/token")
  assert.equal(tok.status, "disabled")
  assert.equal(tok.chainId, 4663)
  assert.equal(tok.chainName, "Robinhood Chain")
  assert.equal(tok.launchpad, null)
  assert.equal((await p.api("/community/api/verify/token?address=0x123")).error.code, "BAD_REQUEST")
  assert.equal((await p.api("/community/api/verify/launch?tx=0x12")).error.code, "BAD_REQUEST")
  const n = await p.api("/community/api/siwe/nonce", {})
  assert.ok(n.nonce && n.domain && n.uri && n.chainId === 4663)
  assert.deepEqual((await p.api("/community/api/polls")).polls, [])
  assert.deepEqual((await p.api("/community/api/treasury")).statements, [])
})

test("admin api refuses without the token", async () => {
  assert.equal((await fetch(`${BASE}/admin/api/stats`)).status, 403)
  assert.equal((await fetch(`${BASE}/admin/api/stats`, { headers: { authorization: "Bearer t0ken" } })).status, 200)
})

test("reconnect keeps the room; language games need a shared language; passed-on prompt reaches the next pair", async () => {
  const a = await new Person("kim").enter("ko"), b = await new Person("lee").enter("id")
  const { A, B, roomId, wa } = await matchPair(a, b, { topics: [] }, { topics: [] })
  assert.equal(wa.commonLanguage, false)
  assert.equal((await A.req("game.invite", { gameType: "G13" })).error.code, "GAME_LANGUAGE")
  assert.equal((await A.req("game.invite", { gameType: "G02" })).ok, true)
  B.close()
  await A.next("partner.reconnecting")
  const B2 = new Client()
  await B2.open(`/ws/room/${roomId}`, await b.ticket({ purpose: "room", roomId }))
  const w = await B2.next("room.welcome")
  assert.equal(w.resumed, true)
  assert.ok(w.invite && !w.invite.fromMe)
  await A.next("partner.back")
  // The server kept both public keys, so the returning browser is handed its partner's key again.
  assert.equal(w.partnerKey, A.keys.pub)
  B2.sh = B.sh
  await chatUntilQualified(A, B2)
  await A.req("room.skip", {})
  const ea = await A.next("room.ended"), eb = await B2.next("room.ended")
  assert.equal(ea.reason, "self_skipped")
  assert.equal(eb.reason, "skipped")
  A.close(); B2.close()
  // an ended room cannot be rejoined
  assert.equal((await a.api("/v1/ws-ticket", { purpose: "room", roomId })).error.code, "ROOM_CLOSED")
  // both picked the same prompt: the next pair starts with it
  await a.api("/v1/passiton/pick", { receipt: ea.closeReceipt, promptId: "pp7" })
  await b.api("/v1/passiton/pick", { receipt: eb.closeReceipt, promptId: "pp7" })
  const c = await new Person("mia").enter(), d = await new Person("noah").enter()
  const m = await matchPair(c, d)
  assert.equal(m.wa.passedPrompt, "pp7")
  m.A.close(); m.B.close()
})

test("too many quick exits pause new chats", async () => {
  const a = await new Person("oscar").enter()
  for (let i = 0; i < 5; i++) {
    const b = await new Person(`p${i}q`).enter()
    const m = await matchPair(a, b)
    await m.A.req("room.skip", {})
    await m.B.next("room.ended")
    m.A.close(); m.B.close()
  }
  assert.equal((await a.api("/v1/ws-ticket", { purpose: "search", region: "global" })).error.code, "FLAGGED")
})

/** A raw request, for things fetch refuses to send (broken escapes, forged headers). */
function rawGet(path: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((res, rej) => {
    const r = request({ host: "127.0.0.1", port: PORT, path, method: "GET", headers }, (m) => {
      m.resume()
      m.on("end", () => res(m.statusCode ?? 0))
    })
    r.on("error", rej)
    r.end()
  })
}

test("broken requests are refused without taking the engine down", async () => {
  for (const path of ["/%E0%A4%A", "/assets/%", "/v1/case/%ZZ", "//[", "/..%2f..%2fpackage.json", "/%00"]) {
    const code = await rawGet(path)
    assert.ok(code >= 200 && code < 500, `${path} -> ${code}`)
  }
  // A cookie with a broken escape is ignored instead of failing every request from that browser.
  assert.equal(await rawGet("/v1/bootstrap", { cookie: "twoup_s=%E0%A4%A; x=%" }), 200)
  assert.equal((await fetch(`${BASE}/v1/status`)).status, 200)
  // Nothing outside the built client is ever served.
  const leak = await fetch(`${BASE}/..%2f..%2fpackage.json`)
  assert.ok(!(await leak.text()).includes("experimental-strip-types"))
})

test("sockets from another site are refused", async () => {
  const a = await new Person("nico").enter()
  const ticket = await a.ticket({ purpose: "search", region: "global" })
  const open = (origin: string) =>
    new Promise<string>((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/search?ticket=${encodeURIComponent(ticket)}`, { origin })
      ws.once("open", () => (ws.close(), res("open")))
      ws.once("error", (e) => res(String(e.message)))
    })
  assert.match(await open("https://evil.example"), /403/)
  assert.equal(await open(`http://127.0.0.1:${PORT}`), "open")
})

test("translation needs a live chat where the reader turned it on", async () => {
  const a = await new Person("odile").enter(), b = await new Person("pavel").enter("es")
  assert.equal((await a.api("/v1/translate", { text: "hola", to: "en" })).error.code, "TRANSLATE_OFF")
  const { A, B, wa } = await matchPair(a, b)
  assert.equal(wa.features.remoteTranslation, true)
  assert.equal((await a.api("/v1/translate", { text: "hola", to: "en" })).error.code, "TRANSLATE_OFF")
  await A.req("translate.consent", { on: true })
  const ok = await a.api("/v1/translate", { text: "hola", to: "en" })
  assert.equal(ok.text, "[en] hola")
  // The partner never turned it on, so nothing of theirs is sent.
  assert.equal((await b.api("/v1/translate", { text: "hello", to: "es" })).error.code, "TRANSLATE_OFF")
  await A.req("translate.consent", { on: false })
  assert.equal((await a.api("/v1/translate", { text: "hola", to: "en" })).error.code, "TRANSLATE_OFF")
  await A.req("room.leave")
  await B.next("room.ended")
})

test("a block closes the meet-again pass for both", async () => {
  const a = await new Person("quinn").enter(), b = await new Person("rosa").enter()
  const { A, B } = await matchPair(a, b)
  await chatUntilQualified(A, B)
  const ta = tokenPair(), tb = tokenPair()
  assert.equal((await A.req("return.vote", { tokenHash: ta.tokenHash })).ok, true)
  assert.equal((await B.req("return.vote", { tokenHash: tb.tokenHash })).ok, true)
  const before = await a.api("/v1/returns/inbox", { items: [{ token: ta.token }], present: true })
  assert.equal(before.items[0].kind, "pass")
  await A.req("room.block")
  await B.next("room.ended")
  const afterA = await a.api("/v1/returns/inbox", { items: [{ token: ta.token }], present: true })
  const afterB = await b.api("/v1/returns/inbox", { items: [{ token: tb.token }], present: true })
  assert.equal(afterA.items[0].kind, "none")
  assert.equal(afterB.items[0].kind, "none")
  assert.equal((await b.api("/v1/returns/invite", { token: tb.token, mode: "live" })).error.code, "UNAVAILABLE")
})

test("admin stats count the reports still waiting", async () => {
  const r = await fetch(`${BASE}/admin/api/stats`, { headers: { authorization: "Bearer t0ken" } })
  const j = (await r.json()) as { ok: boolean; reportsOpen: number }
  assert.equal(j.ok, true)
  assert.ok(j.reportsOpen >= 1, "the report filed earlier in this run is still open")
})

test("today's question: one answer per device, totals only after answering, chat answers count", async () => {
  const bk = () => randomBytes(24).toString("base64url")
  const post = async (path: string, body: unknown) => (await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<Record<string, any>>
  const one = bk(), two = bk()
  const before = await post("/v1/daily", { bk: one })
  assert.equal(before.ok, true)
  assert.match(before.questionId, /^dq\d$/)
  assert.equal(before.mine, null)
  assert.equal(before.share, undefined, "no totals before answering")
  assert.ok(before.nextAt > Date.now())
  const mine = await post("/v1/daily/answer", { bk: one, choice: "a" })
  assert.equal(mine.mine, "a")
  assert.equal(mine.share.a + mine.share.b, 100)
  // A second answer from the same device changes nothing.
  assert.equal((await post("/v1/daily/answer", { bk: one, choice: "b" })).mine, "a")
  assert.equal((await post("/v1/daily/answer", { bk: two, choice: "x" })).error.code, "BAD_REQUEST")
  assert.equal((await post("/v1/daily/answer", { bk: "short", choice: "a" })).error.code, "BAD_REQUEST")
  assert.equal(mine.answers, null, "small head counts stay hidden")
  // An answer picked inside a chat is the same answer.
  const a = await new Person("sami").enter(), b = await new Person("tova").enter()
  const { A, B, wa } = await matchPair(a, b)
  assert.equal((await A.req("prompt.pick", { questionId: wa.question.id, choice: "b", reveal: true })).ok, true)
  assert.equal((await post("/v1/daily", { bk: a.bk })).mine, "b")
  await A.req("room.leave")
  await B.next("room.ended")
})

test("moderation: overview, restricted devices, and the page stays local", async () => {
  const adm = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(BASE + "/admin/api/" + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer t0ken", "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, json: (await r.json()) as Record<string, any> }
  }
  const o = (await adm("overview")).json
  assert.equal(o.ok, true)
  for (const k of ["online", "reportsOpen", "appeals", "restricted", "contactOpen", "devices", "dailyAnswers", "passes", "memoryMb"]) assert.equal(typeof o[k], "number", k)
  // A request that came through the proxy never reaches the page or its API, even with the key.
  assert.equal((await adm("overview", undefined, { "x-real-ip": "203.0.113.9" })).status, 404)
  assert.equal((await fetch(BASE + "/admin/", { headers: { "x-real-ip": "203.0.113.9" } })).status, 404)
  assert.equal((await fetch(BASE + "/admin/api/overview")).status, 403, "no key, no data")

  // Report someone, restrict them from the case, see them listed, then lift it.
  const a = await new Person("ilse").enter(), b = await new Person("joao").enter()
  const { A, B } = await matchPair(a, b)
  const rep = await A.req("report.submit", { category: "spam", note: "mod-test", evidence: [] })
  assert.equal(rep.ok, true)
  await B.next("room.ended").catch(() => {})
  const open = (await adm("reports?status=open")).json.reports as Record<string, any>[]
  const mine = open.find((r) => r.note === "mod-test")!
  assert.ok(mine, "the report is listed")
  assert.equal(typeof mine.reportsAgainst, "number")
  assert.equal((await adm("reports/resolve", { caseId: mine.case_id, outcome: "The reported account was restricted for 1 day.", action: "restrict", days: 1 })).json.ok, true)
  const devs = (await adm("devices")).json.devices as Record<string, any>[]
  assert.ok(devs.some((d) => d.id === mine.reported), "the restricted device is listed")
  assert.equal((await adm("devices/clear", { id: mine.reported })).json.ok, true)
  assert.ok(!((await adm("devices")).json.devices as Record<string, any>[]).some((d) => d.id === mine.reported))
  assert.equal((await adm("devices/clear", { id: "nope" })).status, 404)
  assert.equal((await adm("contact/state", { ref: "nope", status: "done" })).status, 404)
})

test("a restriction also stops a fresh browser from the same address, but not people already there", async () => {
  const from = (ip: string) => ({ "x-real-ip": ip })
  const session = async (bk: string, ip: string) => {
    const r = await fetch(BASE + "/v1/session", { method: "POST", headers: { "content-type": "application/json", ...from(ip) }, body: JSON.stringify({ declared: true, bk, idem: randomBytes(6).toString("hex"), turnstile: null, shareCountry: false, lang: "en" }) })
    return { status: r.status, json: (await r.json()) as Record<string, any>, cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") }
  }
  const bk = () => randomBytes(24).toString("base64url")
  const adm = async (path: string, body?: unknown) => (await fetch(BASE + "/admin/api/" + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer t0ken", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json() as Promise<Record<string, any>>
  const IP = "198.51.100.77"
  const neighbour = bk(), offender = bk()
  assert.equal((await session(neighbour, IP)).status, 200, "someone else on the same network, here first")
  const off = await session(offender, IP)
  assert.equal(off.status, 200)
  // Find the offender's device through a report, then restrict it for a day.
  const me = await new Person("kira").enter()
  const offP = new Person("x"); offP.bk = offender
  for (const c of off.cookie.split("; ")) { const i = c.indexOf("="); offP.jar.set(c.slice(0, i), c.slice(i + 1)) }
  const { A, B } = await matchPair(me, offP)
  assert.equal((await A.req("report.submit", { category: "spam", note: "hold-test", evidence: [] })).ok, true)
  await B.next("room.ended").catch(() => {})
  const rep = ((await adm("reports?status=open")).reports as Record<string, any>[]).find((r) => r.note === "hold-test")!
  // The matchPair ticket came from the test's own address, so tell the engine where the offender really sits.
  assert.equal((await session(offender, IP)).status, 200)
  assert.equal((await adm("reports/resolve", { caseId: rep.case_id, outcome: "The reported account was restricted for 1 day.", action: "restrict", days: 1 })).ok, true)

  assert.equal((await session(offender, IP)).json.error.code, "RESTRICTED", "the device itself")
  assert.equal((await session(bk(), IP)).json.error.code, "RESTRICTED", "a fresh browser from the same address")
  assert.equal((await session(neighbour, IP)).status, 200, "the neighbour who was already there is untouched")
  assert.equal((await session(bk(), "198.51.100.78")).status, 200, "another address is untouched")
  // Lifting the restriction lifts the hold.
  assert.equal((await adm("devices/clear", { id: rep.reported })).ok, true)
  assert.equal((await session(bk(), IP)).status, 200)
})

test("open chats survive a restart: both people reconnect to the same chat", async () => {
  const a = await new Person("lena").enter(), b = await new Person("milo").enter()
  const { A, B, roomId } = await matchPair(a, b)
  await A.say("before the restart")
  const first = await B.next("chat.message")
  const exited = new Promise((r) => proc.once("exit", r))
  proc.kill("SIGTERM")
  await exited
  await boot()
  // The same sessions get new tickets for the same room and are welcomed back as returning.
  const A2 = new Client(), B2 = new Client()
  await A2.open(`/ws/room/${roomId}`, await a.ticket({ purpose: "room", roomId }))
  await B2.open(`/ws/room/${roomId}`, await b.ticket({ purpose: "room", roomId }))
  const wa2 = await A2.next("room.welcome"), wb2 = await B2.next("room.welcome")
  assert.equal(wa2.resumed, true)
  assert.equal(wb2.resumed, true)
  // The public keys come back with the chat, so the same secret still locks and opens messages.
  assert.equal(wa2.partnerKey, B.keys.pub)
  assert.equal(wb2.partnerKey, A.keys.pub)
  A2.sh = A.sh; B2.sh = B.sh
  assert.equal((await B2.say("after the restart")).ok, true)
  const second = await A2.next("chat.message")
  assert.equal((await A2.read(second))?.text, "after the restart")
  assert.ok(second.seq > first.seq, "message numbering continues")
  await A2.req("room.leave")
  await B2.next("room.ended")
})

test("gender: people are paired only when each is someone the other asked for", async () => {
  const quiet = async (c: Client) => assert.equal(await c.next("reserved", 1500).then(() => "reserved", () => "waiting"), "waiting")
  // A woman asking for women and a man asking for women must not meet.
  const w1 = await new Person("nora").enter(), m1 = await new Person("omar").enter()
  const cw1 = await search(w1, { gender: "f", seeks: "f" })
  const cm1 = await search(m1, { gender: "m", seeks: "f" })
  await quiet(cw1)
  // A second woman open to anyone arrives: she fits both, and is paired with whoever waited longest.
  const w2 = await new Person("pia").enter()
  const cw2 = await search(w2, { gender: "f", seeks: "any" })
  const r1 = await cw1.next("reserved"), r2 = await cw2.next("reserved")
  assert.equal(r1.reservationId, r2.reservationId, "the two women are paired")
  await quiet(cm1)
  cw1.close(); cw2.close(); cm1.close()

  // Two men who both asked for women: not paired at first, paired once both have waited out the window.
  const m2 = await new Person("otis").enter(), m3 = await new Person("paul").enter()
  const cm2 = await search(m2, { gender: "m", seeks: "f" }), cm3 = await search(m3, { gender: "m", seeks: "f" })
  await quiet(cm2)
  assert.equal((await cm2.next("reserved", 8000)).reservationId, (await cm3.next("reserved", 8000)).reservationId, "after the window they take each other")
  cm2.close(); cm3.close()
  // A man past his window still gets a woman who fits over a man who only fits because of the window.
  const m4 = await new Person("rami").enter(), m5 = await new Person("sven").enter(), w3 = await new Person("tova").enter()
  const cm4 = await search(m4, { gender: "m", seeks: "f" })
  await new Promise((r) => setTimeout(r, 5200))
  const cm5 = await search(m5, { gender: "m", seeks: "any" }), cw3 = await search(w3, { gender: "f", seeks: "any" })
  assert.equal((await cm4.next("reserved")).reservationId, (await cw3.next("reserved")).reservationId, "the woman is picked first")
  cm4.close(); cw3.close(); cm5.close()

  // Someone who did not say what they are cannot narrow the search: the filter is ignored, so they meet anyone open to anyone.
  const x = await new Person("quin").enter(), y = await new Person("remy").enter()
  const cx = await search(x, { seeks: "f" }), cy = await search(y, { gender: "m" })
  assert.equal((await cx.next("reserved")).reservationId, (await cy.next("reserved")).reservationId)
  cx.close(); cy.close()

  // The partner sees what you said you are.
  const a = await new Person("sol").enter(), b = await new Person("tess").enter()
  const { A, B, wa, wb } = await matchPair(a, b, { gender: "m" }, { gender: "f" })
  assert.equal(wa.partnerGender, "f")
  assert.equal(wb.partnerGender, "m")
  await A.req("room.leave")
  await B.next("room.ended")
})

test("play: players meet players first, and a game they both picked is on the table at once", async () => {
  const talker = await new Person("uma").enter(), p1 = await new Person("vik").enter(), p2 = await new Person("wren").enter()
  // A talker is already waiting; two players arrive and are paired with each other, not with the talker.
  const ct = await search(talker, { intent: "talk", topics: [] })
  const { A, B, wa, wb } = await matchPair(p1, p2, { intent: "play", games: ["G02", "G05"] }, { intent: "play", games: ["G05", "G01"] })
  assert.equal(wa.play, true)
  assert.equal(wa.question, null, "a play room opens with a game, not the question")
  const ga = wb.game ?? (await B.next("game.state")).game
  const gb = wa.game ?? (await A.next("game.state")).game
  assert.equal(ga.type, "G05", "the one game both picked")
  assert.equal(gb.type, "G05")
  assert.equal(await ct.next("reserved", 800).then(() => "reserved", () => "waiting"), "waiting")
  await A.req("room.leave")
  await B.next("room.ended")
  // With nobody else to play, a player and a talker still meet after the wait, as an ordinary chat.
  const p3 = await new Person("xan").enter()
  const cp = await search(p3, { intent: "play", games: ["G01"] })
  const r1 = await ct.next("reserved"), r2 = await cp.next("reserved")
  assert.equal(r1.reservationId, r2.reservationId)
  ct.close(); cp.close()
})
