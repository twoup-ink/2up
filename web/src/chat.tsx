import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { Avatar } from "./pixel/Avatar.tsx"
import { Sprite } from "./pixel/PixelCanvas.tsx"
import { P1_PAL, P2_PAL, PLAYER, PLAYER_GIRL, PLAYER_HIDDEN } from "./pixel/sprites.ts"
import { api, ApiError, browserKey, canTranslateHere, chatLang, type EndInfo, type Ev, flag, type Game, type Invite, matchSound, newVote, prefs, randomKey, recordChat, recordGame, type Series, Sock, translateHere, type Welcome } from "./api.ts"
import { sealMove, TEXT_GAMES } from "./gamecrypt.ts"
import { gameInfo, GamePicker, GameSheet, GROUPS, LANGUAGE_GAMES } from "./games.tsx"
import { countryName, daily, errText, HELD, INTENTS, langName, PRACTICE_LANGS, REGIONS, regionName, REPORT_CATS, t, TOPIC_GROUPS, TOPICS } from "./text.ts"
import { A, app, go, hasSession, Modal, toast, Turnstile, useStore } from "./ui.tsx"
import { checkMessage, RepeatGuard } from "../../server/filter.ts"
import { forgetKeys, lock, myKeys, type MyKeys, shared, type Shared, unlock } from "./e2e.ts"

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const graphemes = (s: string) => [...seg.segment(s)].length

/* ── start sheet: what kind of chat ────────────────────────────── */

const GENDERS: ["" | "m" | "f", string][] = [["m", "A man"], ["f", "A woman"], ["", "Rather not say"]]
const SEEKS: ["any" | "m" | "f", string][] = [["any", "Anyone"], ["m", "Men"], ["f", "Women"]]
const GENDER_NAME = { m: "Man", f: "Woman" } as const

export function StartSheet({ modal }: { modal?: boolean }) {
  const boot = useStore(app).boot!
  const p = useStore(prefs)
  const max = boot.limits.maxTopics
  const q = daily(boot.dailyQuestion)
  const gender = p.gender ?? ""
  const seeks = gender ? (p.seeks ?? "any") : "any"
  const practiceOk = p.intent !== "practice" || (p.speaks && p.wants && p.speaks !== p.wants)
  const games = p.games ?? []
  const toggleGame = (id: string) =>
    prefs.set((x) => {
      const cur = x.games ?? []
      return { ...x, games: cur.includes(id) ? cur.filter((y) => y !== id) : cur.length < 3 ? [...cur, id] : cur }
    })
  const toggleTopic = (id: string) =>
    prefs.set((x) => ({ ...x, topics: x.topics.includes(id) ? x.topics.filter((y) => y !== id) : x.topics.length < max ? [...x.topics, id] : x.topics }))
  const start = () => {
    app.set({ startOpen: false, startGo: Date.now() })
    if (location.pathname !== "/chat") go("/chat")
  }
  const body = (
    <div className="start">
      {!boot.marketOpen && <p className="banner warn">Chat isn't open in your region yet.</p>}
      <h3>I want to</h3>
      <div className="seg" role="radiogroup" aria-label="What kind of chat">
        {INTENTS.map(([k, name, note]) => (
          <button key={k} role="radio" aria-checked={p.intent === k} className={`btn ${p.intent === k ? "primary" : ""}`} onClick={() => prefs.set({ intent: k })}>
            <span>{name}</span>
            <small>{note}</small>
          </button>
        ))}
      </div>

      <h3>
        I am <span className="muted small">optional</span>
      </h3>
      <div className="chips" role="radiogroup" aria-label="What you are">
        {GENDERS.map(([k, name]) => (
          <button key={k || "none"} role="radio" aria-checked={gender === k} className={`chip ${gender === k ? "on" : ""}`} onClick={() => prefs.set(k ? { gender: k } : { gender: "", seeks: "any" })}>
            {name}
          </button>
        ))}
      </div>
      <h3>Chat with</h3>
      <div className="chips" role="radiogroup" aria-label="Who you want to chat with">
        {SEEKS.map(([k, name]) => (
          <button key={k} role="radio" aria-checked={seeks === k} className={`chip ${seeks === k ? "on" : ""}`} disabled={k !== "any" && !gender} onClick={() => prefs.set({ seeks: k })}>
            {name}
          </button>
        ))}
      </div>
      <p className="muted small">
        {gender && seeks !== "any" ? `${seeks === "m" ? "Men" : "Women"} come first. If none is searching within ${Math.round((boot.limits.genderWindowMs ?? 20000) / 1000)} seconds, you're matched with anyone.` : gender ? "You're paired only with people who also chose to chat with you." : "Say what you are to choose men or women. Your partner sees what you picked."}
      </p>

      {p.intent === "practice" ? (
        <div className="practice">
          <label>
            <span className="label">I speak</span>
            <select value={p.speaks} onChange={(e) => prefs.set({ speaks: e.target.value })}>
              <option value="">Choose a language</option>
              {PRACTICE_LANGS.map((c) => <option key={c} value={c}>{langName(c)}</option>)}
            </select>
          </label>
          <label>
            <span className="label">I'm learning</span>
            <select value={p.wants} onChange={(e) => prefs.set({ wants: e.target.value })}>
              <option value="">Choose a language</option>
              {PRACTICE_LANGS.filter((c) => c !== p.speaks).map((c) => <option key={c} value={c}>{langName(c)}</option>)}
            </select>
          </label>
          <p className="muted small">You're paired with someone learning your language who speaks the one you want.</p>
        </div>
      ) : p.intent === "play" ? (
        <div className="play-pick">
          <h3>
            Games you're up for <span className="muted small">{games.length ? `${games.length} of 3` : "any game"}</span>
          </h3>
          <p className="muted small">
            You're paired with someone who also came to play, and a game is on the table the moment you meet: one you both picked if there is one. Pick none and any game can come up.
          </p>
          {GROUPS.map(([id, name, ids]) => (
            <div key={id} className="topic-group">
              <span className="label">{name}</span>
              <div className="chips">
                {ids.map((g) => {
                  const on = games.includes(g)
                  return (
                    <button key={g} className={`chip ${on ? "on" : ""}`} aria-pressed={on} disabled={!on && games.length >= 3} title={gameInfo(g).rule} onClick={() => toggleGame(g)}>
                      {gameInfo(g).en}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <p className="muted small">Word games come up only when you and your partner use the same language.</p>
        </div>
      ) : (
        <>
          <h3>
            Interests <span className="muted small">{p.topics.length} of {max}, optional</span>
          </h3>
          <p className="muted small">A shared interest is tried first for a few seconds, then anyone is welcome.</p>
          {TOPICS.map((g) => (
            <div key={g.id} className="topic-group">
              <span className="label">{TOPIC_GROUPS[g.id] ?? g.id}</span>
              <div className="chips">
                {g.items.map((it) => {
                  const on = p.topics.includes(it.id)
                  return (
                    <button key={it.id} className={`chip ${on ? "on" : ""}`} aria-pressed={on} disabled={!on && p.topics.length >= max} onClick={() => toggleTopic(it.id)}>
                      {it.en}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </>
      )}

      <h3>Region</h3>
      <div className="chips">
        {REGIONS.map(([r, name]) => (
          <button key={r} className={`chip ${p.region === r ? "on" : ""}`} aria-pressed={p.region === r} onClick={() => prefs.set({ region: r, regionChosen: true })}>
            {name}
            {r === boot.suggestedRegion && r !== "global" ? " · near you" : ""}
          </button>
        ))}
      </div>

      {p.intent !== "play" && (
        <div className="card mist today">
          <span className="label">Today's question</span>
          <p>{q.q}</p>
          <p className="muted small">{q.a} or {q.b}? You'll both answer it when you meet.</p>
        </div>
      )}

      <div className="row">
        <button className="btn primary big" disabled={!practiceOk || !boot.marketOpen} onClick={start}>
          {p.intent === "play" ? "Start playing" : "Start chatting"}
        </button>
        {!practiceOk && <span className="muted small">Pick two different languages.</span>}
      </div>
    </div>
  )
  if (modal) return <Modal title="Start a chat" onClose={() => app.set({ startOpen: false })} wide>{body}</Modal>
  return (
    <section className="page start-page">
      <header className="start-side">
        <h1>Start a chat</h1>
        <p className="lede">One person, one private text chat. Pick how you'd like to start.</p>
        <div className="lobby" aria-label="Your choices so far">
          <div className="lobby-scene" aria-hidden="true">
            <div className="lobby-seat">
              <Sprite key={gender} frames={[gender === "f" ? PLAYER_GIRL : gender === "m" ? PLAYER : PLAYER_HIDDEN]} pal={gender === "f" ? P2_PAL : P1_PAL} unit={3} className="bob" />
              <span>1UP</span>
            </div>
            <i className="lobby-link" />
            <div className="lobby-seat open">
              <b>?</b>
              <span>2UP</span>
            </div>
          </div>
          <dl className="lobby-list">
            <div><dt>Mode</dt><dd>{INTENTS.find(([k]) => k === p.intent)?.[1] ?? "Talk"}</dd></div>
            <div><dt>You</dt><dd>{gender ? GENDER_NAME[gender] : "Not shown"}</dd></div>
            <div><dt>Chat with</dt><dd>{SEEKS.find(([k]) => k === seeks)?.[1]}</dd></div>
            {p.intent === "play" ? (
              <div><dt>Games</dt><dd>{games.length ? games.map((g) => gameInfo(g).en).join(", ") : "Any game"}</dd></div>
            ) : p.intent === "practice" ? (
              <div><dt>Languages</dt><dd>{p.speaks && p.wants ? `${langName(p.speaks)} for ${langName(p.wants)}` : "Not chosen"}</dd></div>
            ) : (
              <div><dt>Interests</dt><dd>{p.topics.length ? `${p.topics.length} picked` : "Anything"}</dd></div>
            )}
            <div><dt>Region</dt><dd>{regionName(p.region)}</dd></div>
          </dl>
          <button className="btn big lobby-go" disabled={!practiceOk || !boot.marketOpen} onClick={start}>
            {p.intent === "play" ? "Start playing" : "Start chatting"}
          </button>
          <p className="lobby-note">Nothing you write is saved. Leave whenever you like.</p>
        </div>
      </header>
      {body}
    </section>
  )
}

/* ── gate: 18+ declaration, country choice, human check ────────── */

function Gate({ onDone }: { onDone: () => void }) {
  const boot = useStore(app).boot!
  const p = useStore(prefs)
  const [declared, setDeclared] = useState(false)
  // The country question is asked only when there is a country to show.
  const askCountry = Boolean(boot.countryKnown)
  const [share, setShare] = useState<boolean | null>(!askCountry ? false : p.shareCountryAsked ? p.shareCountry : null)
  const [human, setHuman] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const idem = useRef(randomKey().slice(0, 24))
  const needAge = !boot.ageCached
  const needHuman = Boolean(boot.turnstileSiteKey)
  const missing = needAge && !declared ? "Confirm you're 18 or older." : share === null ? "Choose whether to show your country." : needHuman && !human ? "Complete the human check." : null

  async function submit() {
    if (missing) return setErr(missing)
    setBusy(true)
    setErr(null)
    if (askCountry) prefs.set({ shareCountry: Boolean(share), shareCountryAsked: true })
    try {
      const r = await api<{ exp: number }>("/v1/session", {
        declared: needAge ? declared : undefined,
        bk: browserKey(),
        idem: idem.current,
        turnstile: human,
        shareCountry: Boolean(share),
        lang: chatLang(),
      })
      app.set((s) => ({ ...s, boot: s.boot && { ...s.boot, session: { exp: r.exp }, ageCached: true } }))
      onDone()
    } catch (e) {
      setErr(errText(e))
      setResetKey((k) => k + 1)
      setBusy(false)
    }
  }

  return (
    <section className="page narrow">
      <h1>Before you start</h1>
      <p className="lede">This takes a few seconds and is remembered on this device for a day.</p>
      {needAge && (
        <div className="card">
          <label className="check">
            <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
            <span>
              <b>I'm 18 or older</b>
              <br />
              <span className="muted small">
                Chat is for adults only. Your messages are end-to-end encrypted and never saved: nobody at 2UP can read them. Read the <A href="/rules">rules</A> and <A href="/privacy">privacy notice</A>.
              </span>
            </span>
          </label>
        </div>
      )}
      {askCountry && <div className="card">
        <h3>Show your country to your partner?</h3>
        <p className="muted small">Your partner sees a flag only if you say yes. It also lets you collect flags in your Passport.</p>
        <div className="row">
          <button className={`btn ${share === true ? "primary" : ""}`} aria-pressed={share === true} onClick={() => setShare(true)}>Yes, show my flag</button>
          <button className={`btn ${share === false ? "primary" : ""}`} aria-pressed={share === false} onClick={() => setShare(false)}>No, keep it hidden</button>
        </div>
      </div>}
      {needHuman && (
        <div className="card">
          <h3>Human check</h3>
          <Turnstile siteKey={boot.turnstileSiteKey!} onToken={setHuman} resetKey={resetKey} />
        </div>
      )}
      <div className="row">
        <button className="btn primary big" disabled={busy} onClick={submit}>{busy ? "Checking…" : "Continue"}</button>
        <A className="btn ghost" href="/">Cancel</A>
      </div>
      <p className="small warn" aria-live="polite">{err ?? " "}</p>
    </section>
  )
}

/* ── search ────────────────────────────────────────────────────── */

function Search({ onMatched, onRoom, onExpired }: { onMatched: (roomId: string, ticket: string) => void; onRoom: (roomId: string) => void; onExpired: () => void }) {
  const boot = useStore(app).boot!
  const p = useStore(prefs)
  const [secs, setSecs] = useState(0)
  const [state, setState] = useState<"connecting" | "queued" | "reserved" | "error">("connecting")
  const [err, setErr] = useState<string | null>(null)
  const [keep, setKeep] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const started = useRef(Date.now())
  const sock = useRef<Sock | null>(null)

  useEffect(() => {
    const i = setInterval(() => setSecs(Math.floor((Date.now() - started.current) / 1000)), 500)
    return () => clearInterval(i)
  }, [])

  useEffect(() => {
    let live = true
    const s = new Sock(
      async (e) => {
        if (e.type === "reserved") {
          setState("reserved")
          const r = await s.request("match.ack", { reservationId: e.reservationId })
          if (!r.ok) setState("queued")
        } else if (e.type === "queued" || e.type === "reservation.expired") setState("queued")
        else if (e.type === "matched") {
          s.close()
          matchSound()
          onMatched(e.roomId, e.roomTicket)
        } else if (e.type === "session.movedTab") {
          setErr("Searching continued in another tab.")
          setState("error")
        }
      },
      (code) => {
        if (live && code !== 4001) setTimeout(() => live && setAttempt((a) => a + 1), 1500)
      },
    )
    sock.current = s
    ;(async () => {
      try {
        const tk = await api<{ ticket: string }>("/v1/ws-ticket", { purpose: "search", region: prefs.get().region })
        await s.open("/ws/search", tk.ticket)
        const cur = prefs.get()
        const r = await s.request("queue.join", { gender: cur.gender ?? "", seeks: cur.gender ? (cur.seeks ?? "any") : "any", topics: cur.intent === "talk" ? cur.topics : [], games: cur.intent === "play" ? (cur.games ?? []) : [], intent: cur.intent, speaks: cur.speaks, wants: cur.wants, keepArrival: attempt > 0 })
        if (!live) return
        if (r.ok) setState("queued")
        else if (r.error.code === "ALREADY_IN_ROOM") {
          s.close()
          onRoom(String(r.error.roomId))
        } else if (r.error.code === "SESSION_EXPIRED") {
          s.close()
          onExpired()
        } else {
          setErr(errText(r.error.code))
          setState("error")
          s.close()
        }
      } catch (e) {
        if (!live) return
        const code = (e as { code?: string }).code
        if (code === "SESSION_EXPIRED") return onExpired()
        if (code === "MARKET_CLOSED" || code === "FLAGGED" || code === "RESTRICTED") {
          setErr(errText(code))
          setState("error")
          return
        }
        setTimeout(() => live && setAttempt((a) => a + 1), 2000)
      }
    })()
    return () => {
      live = false
      s.close()
    }
  }, [attempt, p.region, p.intent, p.topics.join(), (p.games ?? []).join(), p.gender, p.seeks])

  const cancel = () => {
    sock.current?.request("queue.cancel", {}, 2000)
    go("/")
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && cancel()
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [])

  const quiet = secs * 1000 >= boot.limits.quietQueueAtMs && !keep && state !== "error"
  // "Men only" / "Women only" holds for a while, then the engine pairs with anyone; the screen says so.
  const only = Boolean(p.gender && p.seeks && p.seeks !== "any")
  const anyone = only && secs * 1000 >= (boot.limits.genderWindowMs ?? Infinity)
  const sought = p.seeks === "m" ? "men" : "women"
  const first = p.intent === "talk" ? p.topics[0] : null
  const picked = p.intent === "play" ? (p.games ?? []) : []
  const title =
    state === "error" ? "Search stopped" : state === "connecting" ? "Connecting…" : state === "reserved" ? "Found someone…" : anyone ? `No ${sought} searching right now. Looking for anyone…` : p.intent === "play" ? (secs < 8 ? "Looking for another player…" : "Looking for anyone up for a game…") : first && secs < 8 ? `Looking for someone into ${t(first)}…` : first ? "Widening the search…" : "Looking for someone…"
  const q = daily(boot.dailyQuestion)
  return (
    <section className="page center search">
      <div className={`radar ${state}`} aria-hidden="true">
        <i /><i /><i />
      </div>
      <h1 aria-live="polite">{title}</h1>
      <p className="pixel timer" aria-label="Time searching">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</p>
      <div className="chips center-chips">
        <span className="chip static">{regionName(p.region)}</span>
        <span className="chip static">{INTENTS.find((x) => x[0] === p.intent)?.[1]}</span>
        {only && <span className="chip static">{anyone ? "Anyone" : p.seeks === "m" ? "Men only" : "Women only"}</span>}
        {p.intent === "practice" && p.speaks && p.wants && <span className="chip static">{langName(p.speaks)} ⇄ {langName(p.wants)}</span>}
        {picked.length > 0 && <span className="chip static">{picked.map((g) => gameInfo(g).en).join(", ")}</span>}
        {p.intent === "talk" && p.topics.length > 0 && <span className="chip static">{p.topics.slice(0, 2).map(t).join(", ")}{p.topics.length > 2 ? ` +${p.topics.length - 2}` : ""}</span>}
      </div>
      {err && <p className="banner warn" role="alert">{err}</p>}
      {quiet ? (
        <div className="card">
          <p><b>It's quiet right now.</b></p>
          {boot.limits.communityHours !== undefined && <p className="muted small">Busiest around {boot.limits.communityHours}:00 local time.</p>}
          <div className="row center-row">
            {p.region !== "global" && <button className="btn small primary" onClick={() => { prefs.set({ region: "global", regionChosen: true }); started.current = Date.now() }}>Search anywhere</button>}
            {only && !anyone && <button className="btn small primary" onClick={() => { prefs.set({ seeks: "any" }); started.current = Date.now() }}>Chat with anyone</button>}
            {p.intent !== "talk" && <button className="btn small" onClick={() => prefs.set({ intent: "talk" })}>Just talk</button>}
            <button className="btn small ghost" onClick={() => setKeep(true)}>Keep waiting</button>
          </div>
        </div>
      ) : (
        <div className="card mist today">
          <span className="label">While you wait</span>
          <p>{q.q}</p>
          <p className="muted small">{q.a} or {q.b}?</p>
        </div>
      )}
      <div className="row center-row">
        {state === "error" ? (
          <button className="btn primary" onClick={() => { setErr(null); setState("connecting"); setAttempt((a) => a + 1) }}>Try again</button>
        ) : null}
        <button className="btn ghost" onClick={cancel}>Cancel <span className="muted small">Esc</span></button>
      </div>
    </section>
  )
}

/* ── room connection: tickets, reconnects, tab moves ───────────── */

function RoomConn({ roomId, ticket, onEnded }: { roomId: string; ticket?: string; onEnded: (i: EndInfo) => void }) {
  const [welcome, setWelcome] = useState<Welcome | null>(null)
  const [link, setLink] = useState<"up" | "reconnecting">("up")
  const [moved, setMoved] = useState(false)
  const cur = useRef<Sock | null>(null)
  const listeners = useRef(new Set<(e: Ev) => void>())
  const early = useRef<Ev[]>([])
  const done = useRef(false)
  const last = useRef<Welcome | null>(null)

  async function connect(first?: string) {
    for (let i = 0; i < 12 && !done.current; i++) {
      try {
        const tk = first && i === 0 ? first : (await api<{ ticket: string }>("/v1/ws-ticket", { purpose: "room", roomId })).ticket
        const s = new Sock(
          (e) => {
            if (e.type === "room.welcome") {
              last.current = e as unknown as Welcome
              setWelcome(e as unknown as Welcome)
              setLink("up")
            } else if (e.type === "room.ended") {
              done.current = true
              forgetKeys(roomId)
              s.close()
              onEnded({ reason: e.reason, closeReceipt: e.closeReceipt, qualified: e.qualified, eligible: e.eligible, kind: e.kind, roomId, welcome: last.current })
              return
            } else if (e.type === "session.movedTab") setMoved(true)
            // The chat screen may still be mounting when the first events land: keep them for it.
            if (listeners.current.size) listeners.current.forEach((l) => l(e))
            else early.current.push(e)
          },
          (code) => {
            if (done.current) return
            if (code === 4001) return setMoved(true)
            setLink("reconnecting")
            setTimeout(() => connect(), 800)
          },
        )
        await s.open(`/ws/room/${roomId}`, tk)
        cur.current?.close()
        cur.current = s
        return
      } catch (e) {
        const code = (e as { code?: string }).code
        if (code === "ROOM_CLOSED" || code === "SESSION_EXPIRED") {
          done.current = true
          onEnded({ reason: "timeout", closeReceipt: null, qualified: false, eligible: false, kind: "random", roomId, welcome: last.current })
          return
        }
        setLink("reconnecting")
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** i, 5000)))
      }
    }
  }

  useEffect(() => {
    connect(ticket)
    const online = () => connect()
    window.addEventListener("online", online)
    return () => {
      window.removeEventListener("online", online)
      done.current = true
      cur.current?.close()
    }
  }, [])

  if (moved)
    return (
      <section className="page center narrow">
        <h1>Open in another tab</h1>
        <p className="lede">This chat moved to another tab or window.</p>
        <button className="btn primary" onClick={() => { setMoved(false); connect() }}>Use it here</button>
      </section>
    )
  if (!welcome) return <section className="page center"><p className="muted pixel">Joining the chat…</p></section>
  return <Room welcome={welcome} link={link} conn={() => cur.current} subscribe={(f) => (listeners.current.add(f), early.current.splice(0).forEach((e) => f(e)), () => void listeners.current.delete(f))} />
}

/* ── the room ──────────────────────────────────────────────────── */

interface Msg {
  key: string
  seq?: number
  seat: 0 | 1
  text: string
  mac?: string
  /** The locked form that crossed the wire, and this one message's key: sent with a report only if the message is ticked. */
  box?: string
  mkey?: string
  at: number
  status: "sending" | "sent" | "held" | "failed"
  held?: string
  translated?: string
}
interface Sys {
  key: string
  sys: string
  tone?: "good" | "warn" | "meet"
}
type Item = Msg | Sys
const isSys = (x: Item): x is Sys => "sys" in x

interface Question {
  id: string
  state: "open" | "revealed" | "removed"
  mine: string | null
  theirs: string | null
  partnerReady: boolean
  reveal: boolean
}

function Room({ welcome: w, link, conn, subscribe }: { welcome: Welcome; link: "up" | "reconnecting"; conn: () => Sock | null; subscribe: (f: (e: Ev) => void) => () => void }) {
  const boot = useStore(app).boot!
  const me = w.seat
  const [items, setItems] = useState<Item[]>(() => {
    const first: Item[] = [{ key: "start", sys: w.kind === "return" ? "You're back together. Say hi." : "You're connected. Say hi." }]
    if (w.passedPrompt) first.push({ key: "pp", sys: `Passed on by an earlier pair: ${t(w.passedPrompt)}`, tone: "meet" })
    return first
  })
  const [text, setText] = useState("")
  const [typing, setTyping] = useState(false)
  const [away, setAway] = useState(!w.partnerConnected && w.resumed)
  const [q, setQ] = useState<Question | null>(w.question ? { ...w.question, theirs: w.question.theirs ?? null, partnerReady: false, reveal: true } : null)
  const [unlocked, setUnlocked] = useState(false)
  const [voted, setVoted] = useState(() => Boolean(sessionStorage.getItem(`app.voted.${w.roomId}`)))
  const [game, setGame] = useState<Game | null>(w.game)
  const [series, setSeries] = useState<Series>(w.series)
  const [invite, setInvite] = useState<Invite | null>(w.invite)
  const [idle, setIdle] = useState(false)
  const [sheet, setSheet] = useState(Boolean(w.game && !w.game.done))
  const [picker, setPicker] = useState(false)
  const [report, setReport] = useState(false)
  const [armSkip, setArmSkip] = useState(false)
  const gameRef = useRef(game)
  gameRef.current = game
  const finished = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const typingOn = useRef(false)
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const add = (x: Item) => setItems((l) => [...l, x])
  // End-to-end encryption: this tab's key pair, the secret shared with the partner, and the code both can compare.
  const mine = useRef<Promise<MyKeys> | null>(null)
  const secret = useRef<Shared | null>(null)
  const partnerKey = useRef<string | null>(null)
  const waiting = useRef<(() => void)[]>([])
  const inbox = useRef<Promise<void>>(Promise.resolve())
  const repeats = useRef(new RepeatGuard())
  const [code, setCode] = useState<string | null>(null)
  async function secure(key: string | null | undefined) {
    if (!key || key === partnerKey.current || !mine.current) return
    const again = partnerKey.current !== null
    partnerKey.current = key
    const sh = await shared(await mine.current, key)
    if (partnerKey.current !== key) return
    secret.current = sh
    setCode(sh.code)
    add({ key: `e2e${key.slice(1, 12)}`, sys: `${again ? "Your partner reopened the chat, so it was locked again. " : ""}End-to-end encrypted: only the two of you can read this chat. Safety code ${sh.code}, the same on both screens.`, tone: "good" })
    for (const f of waiting.current.splice(0)) f()
  }
  /** The shared secret, waiting a few seconds for the partner's key if it has not arrived yet. */
  const whenSecure = () =>
    secret.current
      ? Promise.resolve(secret.current)
      : new Promise<Shared | null>((res) => {
          const f = () => res(secret.current)
          waiting.current.push(f)
          setTimeout(() => (waiting.current.includes(f) ? (waiting.current.splice(waiting.current.indexOf(f), 1), res(null)) : 0), 8000)
        })
  useEffect(() => {
    mine.current = myKeys(w.roomId)
    mine.current.then((k) => {
      conn()?.request("key.set", { key: k.pub })
      secure(w.partnerKey)
    })
  }, [])
  const note = (sys: string, tone?: Sys["tone"]) => add({ key: `s${Date.now()}${Math.random()}`, sys, tone })

  useEffect(
    () =>
      subscribe((e) => {
        switch (e.type) {
          case "room.welcome":
            setAway(!e.partnerConnected)
            setGame(e.game)
            setSeries(e.series)
            setInvite(e.invite)
            // A new connection: the server keeps only the public keys, so say ours again and pick up the partner's.
            mine.current?.then((k) => conn()?.request("key.set", { key: k.pub }))
            secure(e.partnerKey)
            break
          case "key.partner":
            secure(e.key)
            break
          case "chat.message":
            setTyping(false)
            // Messages are opened one after another, so they show in the order they were sent.
            inbox.current = inbox.current.then(async () => {
              const sh = await whenSecure()
              const open = sh && (await unlock(sh.secret, e.box))
              if (!open) return note("A message from your partner couldn't be opened: it was sent while the chat was reconnecting.", "warn")
              // The same rules the sender's browser applied, checked again here.
              if (!checkMessage(open.text, boot.limits.maxGraphemes).ok) return note("A message was hidden: links and wallet addresses aren't allowed.", "warn")
              // A mark in the tab title for a message that arrives while you're looking elsewhere.
              if (document.hidden && prefs.get().sound) document.title = "• New message · 2UP"
              add({ key: e.messageId, seq: e.seq, seat: e.seat, text: open.text, mac: e.mac, box: e.box, mkey: open.key, at: e.at, status: "sent" })
            })
            break
          case "chat.typing":
            setTyping(Boolean(e.on))
            break
          case "partner.reconnecting":
            setAway(true)
            note("Your partner's connection dropped. Waiting for them to come back…", "warn")
            break
          case "partner.back":
            setAway(false)
            note("Your partner is back.", "good")
            break
          case "prompt.revealed":
            setQ((x) => x && { ...x, state: "revealed", mine: e.mine, theirs: e.theirs })
            break
          case "prompt.partnerReady":
            setQ((x) => x && { ...x, partnerReady: true })
            break
          case "prompt.removed":
            setQ((x) => x && { ...x, state: "removed" })
            break
          case "room.qualified":
            recordChat(w)
            note("This chat now counts in your Passport.", "good")
            break
          case "return.unlocked":
            setUnlocked(true)
            if (w.features.returns) note("Meet again is open. If you both choose it, you each get a 7-day pass.", "meet")
            break
          case "room.idleWarning":
            setIdle(true)
            break
          case "game.invited":
            setInvite({ gameType: e.gameType, fromMe: false, until: e.until })
            break
          case "game.declined":
            setInvite(null)
            note("Your partner said not now.")
            break
          case "game.inviteCancelled":
            setInvite(null)
            break
          case "game.state": {
            const g = e.game as Game
            setGame(g)
            setSeries(e.series)
            setInvite(null)
            if (e.started) {
              setSheet(true)
              prefs.set((p) => ({ ...p, recentGames: [g.type, ...p.recentGames.filter((x) => x !== g.type)].slice(0, 5) }))
            }
            if (g.done && finished.current !== g.gameId) {
              finished.current = g.gameId
              recordGame(g.type, w.roomId)
            }
            break
          }
          case "game.ended":
            setGame(e.game)
            if (e.by === "partner") note(`Your partner ended ${t(e.game.type)}.`)
            break
        }
      }),
    [],
  )

  useLayoutEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [items, typing, q])

  function stopTyping() {
    clearTimeout(typingTimer.current)
    if (typingOn.current) {
      conn()?.raw({ type: "chat.typing", payload: { on: false } })
      typingOn.current = false
    }
  }
  function onType(v: string) {
    setText(v)
    if (v && !typingOn.current) {
      conn()?.raw({ type: "chat.typing", payload: { on: true } })
      typingOn.current = true
    }
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(stopTyping, 3000)
  }

  async function send(retry?: Msg) {
    const body = (retry?.text ?? text).trim()
    if (!body) return
    const key = retry?.key ?? `l${Date.now()}${Math.random()}`
    if (retry) setItems((l) => l.map((x) => (!isSys(x) && x.key === key ? { ...x, status: "sending" } : x)))
    else {
      add({ key, seat: me, text: body, at: Date.now(), status: "sending" })
      setText("")
    }
    stopTyping()
    const held = (reason: string) => setItems((l) => l.map((x) => (!isSys(x) && x.key === key ? { ...x, status: "held", held: reason } : x)))
    // The rules run here, in this browser, before the message is locked: the server cannot read it to check.
    const ok = checkMessage(body, boot.limits.maxGraphemes)
    if (!ok.ok) return held(ok.reason ?? "too_long")
    // The server measures a locked message in bytes: a message made of very long emoji can pass the character count and still be too big.
    if (new TextEncoder().encode(ok.text).length > boot.limits.maxGraphemes * 8) return held("too_long")
    if (!retry && !repeats.current.check(ok.text)) return held("spam")
    const s = conn()
    const sh = s ? await whenSecure() : null
    const locked = sh ? await lock(sh.secret, ok.text) : null
    const r = s && locked ? await s.request<{ seq: number; mac: string }>("chat.send", { box: locked.box }) : ({ ok: false, error: { code: "offline" } } as const)
    setItems((l) =>
      l.map((x) => {
        if (isSys(x) || x.key !== key) return x
        if (r.ok) return { ...x, status: "sent", seq: r.result.seq, mac: r.result.mac, text: ok.text, box: locked!.box, mkey: locked!.key }
        if (r.error.code === "CONTENT_HELD" || r.error.code === "TOO_LONG") return { ...x, status: "held", held: String(r.error.reason ?? "too_long") }
        return { ...x, status: "failed" }
      }),
    )
    if (r.ok) {
      setIdle(false)
      if (ok.contact) note("Careful with handles and numbers: once shared, they can't be taken back.", "warn")
    }
  }

  // Translation is offered when the setting is on and either this browser or the server can do it;
  // it then has to be turned on in each chat before any message is translated.
  useEffect(() => {
    const back = () => !document.hidden && (document.title = "In a chat · 2UP")
    document.addEventListener("visibilitychange", back)
    return () => document.removeEventListener("visibilitychange", back)
  }, [])
  const canTr = useStore(prefs).translate && (canTranslateHere() || w.features.remoteTranslation)
  const [tr, setTr] = useState(false)
  const translate = async (text: string): Promise<string | null> => {
    let r: Awaited<ReturnType<typeof translateHere>> = "nopair"
    try {
      r = await translateHere(text, w.partnerCountry, () => toast("Getting the language pack, one moment…"))
    } catch {
      /* fall through to the server */
    }
    let later = false
    if (typeof r !== "object" && r !== "same" && w.features.remoteTranslation)
      try {
        const out = (await api<{ text: string }>("/v1/translate", { text, to: chatLang() })).text
        if (out) r = { out }
      } catch (e) {
        later = e instanceof ApiError && ["TRANSLATE_QUOTA", "RATE_LIMITED", "TRANSLATE_FAILED", "offline"].includes(e.code)
      }
    if (typeof r === "object") return r.out
    toast(later ? "Translation is busy. Try again later." : r === "same" ? "This message is already in your language." : r === "nopair" ? "Your browser can't translate this language yet." : "Translation isn't available in this browser.")
    return null
  }
  const req = async (type: string, payload: unknown = {}) => {
    const r = await conn()?.request(type, payload, 6000)
    if (r && !r.ok) toast(errText(r.error.code))
    return r
  }

  async function voteMeet() {
    const { tokenHash } = await newVote("pending", w.roomId)
    const r = await conn()?.request("return.vote", { tokenHash })
    if (r?.ok) {
      setVoted(true)
      sessionStorage.setItem(`app.voted.${w.roomId}`, "1")
      toast("Saved. If your partner chooses it too, you'll find them in Contacts.")
    } else toast(errText(r?.error.code ?? "generic"))
  }

  async function pick(choice: "a" | "b") {
    if (!q) return
    const r = await conn()?.request("prompt.pick", { questionId: q.id, choice, reveal: q.reveal })
    if (r?.ok) setQ((x) => x && { ...x, mine: choice })
  }

  async function move(m: unknown): Promise<{ ok: boolean; code?: string }> {
    const g = gameRef.current
    if (!g) return { ok: false }
    const s = conn()
    if (!s) return { ok: false, code: "offline" }
    // words typed in a game are locked here first, like chat messages; the server gets only the locked box
    let out: unknown = m
    if (TEXT_GAMES.includes(g.type)) {
      const sh = await whenSecure()
      if (!sh) return { ok: false, code: "generic" }
      const sealed = await sealMove(g.type, m, sh.secret)
      if ("code" in sealed) return { ok: false, code: sealed.code }
      out = sealed.move
    }
    const r = await s.request("game.move", { gameId: g.gameId, roundId: g.roundId, expectedVersion: g.version, move: out })
    if (r.ok) return { ok: true }
    const snap = r.error.snapshot as Partial<Game> | undefined
    if (snap) setGame((cur) => (cur ? { ...cur, ...snap } : cur))
    return { ok: false, code: r.error.code }
  }

  async function inviteGame(type: string) {
    setPicker(false)
    const r = await conn()?.request<{ until: number }>("game.invite", { gameType: type })
    if (r?.ok) setInvite({ gameType: type, fromMe: true, until: r.result.until })
    else toast(errText(r?.error.code ?? "generic"))
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || report || picker) return
      if (sheet) return setSheet(false)
      if (armSkip) return void req("room.skip")
      setArmSkip(true)
      setTimeout(() => setArmSkip(false), 2500)
    }
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [armSkip, report, picker, sheet])

  const qd = q ? daily(q.id) : null
  const gameLive = Boolean(game && !game.done)
  const n = graphemes(text)
  const canMeet = w.features.returns && w.kind === "random" && unlocked
  const langOk = w.commonLanguage || w.practice

  return (
    <section className="room">
      <header className="room-head card">
        <div className="partner">
          <span className={`avatar c-${w.partnerColor}`} aria-hidden="true">
            <Avatar color={w.partnerColor} girl={w.partnerGender === "f"} hidden={!w.partnerGender} />
          </span>
          <div>
            <b>{w.kind === "return" ? "Meet again" : "Your partner"}</b>
            <span className="muted small">
              {away ? "Reconnecting…" : typing ? "Typing…" : "Here now"}
              {w.partnerGender && ` · ${GENDER_NAME[w.partnerGender]}`}
              {w.partnerCountry && ` · ${flag(w.partnerCountry)} ${countryName(w.partnerCountry)}`}
              {w.sharedInterest && ` · both into ${t(w.sharedInterest)}`}
              {w.practice && " · language practice"}
              {w.play && " · here to play"}
            </span>
          </div>
        </div>
        <div className="room-actions">
          {w.features.games && <button className="btn small act-games" onClick={() => (gameLive ? setSheet(true) : setPicker(true))}>{gameLive ? "Back to game" : "Games"}</button>}
          {canMeet && <button className="btn small sky" disabled={voted} onClick={voteMeet}>{voted ? "Meet again: saved" : "Meet again"}</button>}
          {canTr && (
            <button className="btn small ghost" aria-pressed={tr} onClick={() => { const on = !tr; setTr(on); req("translate.consent", { on }); toast(on ? "Translation on for this chat: tap Show translation under a message." : "Translation off.") }}>
              {tr ? "Translate ✓" : "Translate"}
            </button>
          )}
          <button className="btn small ghost" onClick={() => setReport(true)}>Report</button>
          <button className="btn small ghost" onClick={() => confirm("Block this person? The chat ends and you won't be matched again.") && req("room.block")}>Block</button>
          <button className="btn small act-next" onClick={() => req("room.skip")} title="Next (Esc twice)">Next</button>
          <button className="btn small danger act-leave" onClick={() => req("room.leave")}>Leave</button>
        </div>
      </header>

      {link === "reconnecting" && <p className="banner warn">Reconnecting to the chat…</p>}
      {armSkip && <p className="banner">Press Esc again to move on to someone new.</p>}
      {idle && <p className="banner warn">It's been quiet for a while. Send a message to keep the chat open.</p>}

      {invite && !gameLive && (
        <div className="card sky invite" role="status">
          {invite.fromMe ? (
            <>
              <span>Invited your partner to <b>{t(invite.gameType)}</b>. Waiting for an answer…</span>
              <button className="btn small ghost" onClick={async () => { await req("game.cancelInvite"); setInvite(null) }}>Cancel</button>
            </>
          ) : (
            <>
              <span>Your partner wants to play <b>{t(invite.gameType)}</b>.</span>
              <div className="row">
                <button className="btn small primary" onClick={() => req("game.respond", { accept: true })}>Play</button>
                <button className="btn small" onClick={async () => { await req("game.respond", { accept: false }); setInvite(null) }}>Not now</button>
              </div>
            </>
          )}
        </div>
      )}

      {game && sheet && (
        <GameSheet
          secret={secret.current?.secret ?? null}
          game={game}
          series={series[game.type] ?? null}
          me={me}
          move={move}
          onEnd={() => req("game.end")}
          onAgain={() => inviteGame(game.type)}
          onOther={() => setPicker(true)}
          onHide={() => setSheet(false)}
        />
      )}

      {q && qd && q.state !== "removed" && (
        <div className="card mist opener">
          <div className="row between">
            <span className="label">Today's question</span>
            {q.state === "open" && !q.mine && <button className="link small" onClick={() => req("prompt.dismiss")}>Skip question</button>}
          </div>
          <p><b>{qd.q}</b></p>
          {q.state === "revealed" ? (
            <>
              <p className="small">
                You: <b>{q.mine === "a" ? qd.a : qd.b}</b> · Partner: <b>{q.theirs ? (q.theirs === "a" ? qd.a : qd.b) : "kept private"}</b>
              </p>
              <p className="muted small">{q.mine === q.theirs ? "Same answer. " : q.theirs ? "Different answers. " : ""}Next: {qd.follow}</p>
            </>
          ) : q.mine ? (
            <p className="muted small">You picked {q.mine === "a" ? qd.a : qd.b}. {q.partnerReady ? "Your partner answered too…" : "Waiting for your partner…"}</p>
          ) : (
            <>
              <div className="row">
                <button className="btn small" onClick={() => pick("a")}>{qd.a}</button>
                <button className="btn small" onClick={() => pick("b")}>{qd.b}</button>
              </div>
              <label className="check small">
                <input type="checkbox" checked={!q.reveal} onChange={(e) => setQ((x) => x && { ...x, reveal: !e.target.checked })} />
                Keep my answer private
              </label>
              {q.partnerReady && <p className="muted small">Your partner already answered.</p>}
            </>
          )}
        </div>
      )}
      <div className="messages" ref={listRef} aria-live="polite">
        {items.map((x) =>
          isSys(x) ? (
            <p key={x.key} className={`sys ${x.tone ?? ""}`}>{x.sys}</p>
          ) : (
            <MessageRow key={x.key} m={x} mine={x.seat === me} onRetry={() => send(x)} translate={canTr && tr && x.seat !== me ? translate : null} onTranslated={(tr) => setItems((l) => l.map((y) => (!isSys(y) && y.key === x.key ? { ...y, translated: tr } : y)))} />
          ),
        )}
        {typing && <p className="sys typing">Your partner is typing…</p>}
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
        <textarea
          aria-label="Message"
          value={text}
          placeholder="Write a message"
          rows={1}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="composer-side">
          {n > boot.limits.maxGraphemes * 0.8 && <span className={`small count ${n > boot.limits.maxGraphemes ? "warn" : "muted"}`} aria-label="Characters">{n}/{boot.limits.maxGraphemes}</span>}
          <button className="btn primary" disabled={!text.trim()}>Send</button>
        </div>
      </form>

      {picker && (
        <Modal title="Pick a game" onClose={() => setPicker(false)} wide>
          <GamePicker languageOk={langOk} busy={gameLive} recent={prefs.get().recentGames} series={series} onPick={inviteGame} />
          {!langOk && <p className="muted small">Word games ({LANGUAGE_GAMES.length}) need you both to write the same language.</p>}
        </Modal>
      )}
      {report && <ReportDrawer items={items.filter((x): x is Msg => !isSys(x) && Boolean(x.mac && x.box && x.mkey))} me={me} conn={conn} onClose={() => setReport(false)} />}
    </section>
  )
}

function MessageRow({ m, mine, onRetry, translate, onTranslated }: { m: Msg; mine: boolean; onRetry: () => void; translate: ((text: string) => Promise<string | null>) | null; onTranslated: (t: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(true)
  return (
    <div className={`msg ${mine ? "mine" : "theirs"} ${m.status}`}>
      <div className="msg-bubble">
        {m.translated && show ? m.translated : m.text}
        {m.translated && show && <span className="translated">Machine translated</span>}
      </div>
      {m.status === "sending" && <span className="msg-meta">Sending…</span>}
      {m.status === "held" && <span className="msg-meta warn">{HELD[m.held ?? ""] ?? HELD.too_long}</span>}
      {m.status === "failed" && (
        <span className="msg-meta warn">
          Not sent. <button className="link" onClick={onRetry}>Try again</button>
        </span>
      )}
      {(translate || m.translated) && (
        <button
          className="link small msg-meta"
          disabled={busy}
          aria-busy={busy}
          onClick={async () => {
            if (m.translated) return setShow((v) => !v)
            if (!translate) return
            setBusy(true)
            const out = await translate(m.text)
            if (out) {
              onTranslated(out)
              setShow(true)
            }
            setBusy(false)
          }}
        >
          {busy ? "Translating…" : m.translated && show ? "Show original" : "Show translation"}
        </button>
      )}
    </div>
  )
}

/* ── report from inside the room ───────────────────────────────── */

function ReportDrawer({ items, me, conn, onClose }: { items: Msg[]; me: 0 | 1; conn: () => Sock | null; onClose: () => void }) {
  const [cat, setCat] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const theirs = items.filter((x) => x.seat !== me).slice(-20)
  async function submit() {
    if (!cat) return
    setBusy(true)
    const evidence = items.filter((x) => picked.includes(x.key)).map((x) => ({ seq: x.seq, seat: x.seat, box: x.box, mac: x.mac, key: x.mkey }))
    const r = await conn()?.request<{ caseReceipt: string }>("report.submit", { category: cat, evidence, note: note.trim() || undefined })
    if (r?.ok) sessionStorage.setItem("app.lastCase", r.result.caseReceipt)
    else {
      toast(errText(r?.error.code ?? "generic"))
      setBusy(false)
    }
  }
  return (
    <Modal title="Report this chat" onClose={onClose} wide>
      <p className="muted small">The chat ends and you won't be matched with this person again. Your chat is encrypted, so we can't see it: only the messages you tick are unlocked and sent with the report.</p>
      <h3>What happened?</h3>
      <div className="chips">
        {REPORT_CATS.map(([k, name]) => (
          <button key={k} className={`chip ${cat === k ? "on" : ""}`} aria-pressed={cat === k} onClick={() => setCat(k)}>{name}</button>
        ))}
      </div>
      <h3>Messages to include <span className="muted small">{picked.length} of 5</span></h3>
      {theirs.length === 0 ? (
        <p className="muted small">Your partner hasn't sent anything yet.</p>
      ) : (
        <div className="evidence">
          {theirs.map((x) => {
            const on = picked.includes(x.key)
            return (
              <label key={x.key} className="check">
                <input type="checkbox" checked={on} disabled={!on && picked.length >= 5} onChange={() => setPicked((p) => (on ? p.filter((k) => k !== x.key) : [...p, x.key]))} />
                <span className="small">{x.text}</span>
              </label>
            )
          })}
        </div>
      )}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Anything else we should know (optional)" aria-label="Note" />
      <div className="row">
        <button className="btn primary" disabled={!cat || busy} onClick={submit}>{busy ? "Sending…" : "Send report and leave"}</button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

/* ── after the chat ────────────────────────────────────────────── */

const ENDED: Record<string, string> = {
  left: "Your partner left the chat.",
  skipped: "Your partner moved on.",
  timeout: "The chat was disconnected.",
  idle: "The chat closed after a quiet spell.",
  blocked: "The chat has ended.",
  reported: "The chat has ended.",
  revoked: "This meeting is no longer available.",
  self_left: "You left the chat.",
  self_skipped: "You moved on.",
  self_timeout: "You were disconnected.",
  self_blocked: "You blocked this person.",
  self_reported: "Report sent. The chat is closed.",
}

function Ended({ info, onAgain }: { info: EndInfo; onAgain: () => void }) {
  const boot = useStore(app).boot!
  const [rated, setRated] = useState<boolean | null>(null)
  const [voted, setVoted] = useState(() => Boolean(sessionStorage.getItem(`app.voted.${info.roomId}`)))
  const [saved, setSaved] = useState(false)
  const [passed, setPassed] = useState<string | null>(null)
  const [lateReport, setLateReport] = useState(false)
  const [lateCase, setLateCase] = useState<string | null>(null)
  const reported = info.reason === "self_reported"
  const lastCase = reported ? sessionStorage.getItem("app.lastCase") : null
  const receipt = info.closeReceipt
  const blocked = info.reason === "self_blocked" || info.reason === "blocked"

  useEffect(() => {
    if (info.reason === "self_skipped" && !info.eligible) {
      const tm = setTimeout(onAgain, 600)
      return () => clearTimeout(tm)
    }
  }, [])

  async function rate(up: boolean) {
    setRated(up)
    try {
      await api("/v1/rate", { receipt, up })
    } catch {
      /* rating is best effort */
    }
  }
  async function meet() {
    const { tokenHash } = await newVote("pending", info.roomId)
    try {
      await api("/v1/returns/vote", { receipt, tokenHash })
      setVoted(true)
      sessionStorage.setItem(`app.voted.${info.roomId}`, "1")
      toast("Saved. If your partner chooses it too, you'll find them in Contacts.")
    } catch (e) {
      toast(errText(e))
    }
  }
  async function saveContact() {
    const { tokenHash } = await newVote("pendingContact", info.roomId)
    try {
      await api("/v1/returns/contact", { receipt, tokenHash })
      setSaved(true)
    } catch (e) {
      toast(errText(e))
    }
  }
  async function pass(id: string) {
    setPassed(id)
    try {
      await api("/v1/passiton/pick", { receipt, promptId: id })
    } catch {
      /* best effort */
    }
  }

  const showMeet = boot.features.returns && info.eligible && receipt && !reported && !blocked && info.kind === "random"
  const showSave = info.kind === "return" && receipt && !reported && !blocked
  const showPass = boot.features.passItOn && info.qualified && receipt && !reported
  return (
    <section className="page narrow ended">
      <h1>Chat ended</h1>
      <p className="lede">{ENDED[info.reason] ?? "The chat has ended."}</p>
      <div className="row">
        <button className="btn primary big" onClick={onAgain}>Find someone new</button>
        <A className="btn ghost" href="/">Home</A>
      </div>

      {reported && (
        <div className="card blush">
          <b>Thanks for reporting.</b>
          <p className="small">You won't be matched with this person again.{lastCase && " Follow the review with your case number:"}</p>
          {lastCase && <A className="mono" href={`/case/${lastCase}`}>{lastCase}</A>}
        </div>
      )}

      {receipt && !reported && (
        <div className="card">
          <b>How was this chat?</b>
          <p className="muted small">Anonymous. It helps keep matching friendly.</p>
          {rated === null ? (
            <div className="row">
              <button className="btn small" onClick={() => rate(true)}>Good</button>
              <button className="btn small" onClick={() => rate(false)}>Not good</button>
            </div>
          ) : (
            <p className="small good">Thanks for the feedback.</p>
          )}
        </div>
      )}

      {showMeet && (
        <div className="card sky">
          <b>Meet again?</b>
          <p className="muted small">If you both say yes, you each get a private 7-day pass in Contacts. No names or numbers are shared.</p>
          {voted ? <p className="small good">Saved. Check Contacts in a few minutes.</p> : <button className="btn primary small" onClick={meet}>Yes, meet again</button>}
        </div>
      )}

      {showSave && (
        <div className="card sky">
          <b>Save as contact</b>
          <p className="muted small">Keeps this person in Contacts for a year instead of a week. Only saved if you both choose it.</p>
          {saved ? <p className="small good">Saved on your side. Check Contacts soon.</p> : <button className="btn primary small" onClick={saveContact}>Save as contact</button>}
        </div>
      )}

      {showPass && (
        <div className="card">
          <b>Pass a question on</b>
          <p className="muted small">If you and your partner pick the same one, the next pair to meet starts with it.</p>
          <div className="stack">
            {boot.passPrompts.map((id) => (
              <button key={id} className={`btn small ${passed === id ? "primary" : ""}`} disabled={Boolean(passed) && passed !== id} onClick={() => !passed && pass(id)}>
                {t(id)}
              </button>
            ))}
          </div>
        </div>
      )}

      {receipt && !reported && (
        <p className="small">
          {lateCase ? (
            <>Report sent. Case number: <A className="mono" href={`/case/${lateCase}`}>{lateCase}</A></>
          ) : (
            <button className="link" onClick={() => setLateReport(true)}>Report this chat</button>
          )}
        </p>
      )}
      {lateReport && receipt && <LateReport receipt={receipt} onClose={() => setLateReport(false)} onDone={(c) => { setLateCase(c); setLateReport(false) }} />}
    </section>
  )
}

function LateReport({ receipt, onClose, onDone }: { receipt: string; onClose: () => void; onDone: (caseReceipt: string) => void }) {
  const [cat, setCat] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Report this chat" onClose={onClose}>
      <p className="muted small">The chat has ended, so no messages are attached. You won't be matched with this person again.</p>
      <div className="chips">
        {REPORT_CATS.map(([k, name]) => (
          <button key={k} className={`chip ${cat === k ? "on" : ""}`} aria-pressed={cat === k} onClick={() => setCat(k)}>{name}</button>
        ))}
      </div>
      <div className="row">
        <button
          className="btn primary"
          disabled={!cat || busy}
          onClick={async () => {
            setBusy(true)
            try {
              onDone((await api<{ caseReceipt: string }>("/v1/report", { receipt, category: cat })).caseReceipt)
            } catch (e) {
              toast(errText(e))
              setBusy(false)
            }
          }}
        >
          Send report
        </button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

/* ── the flow ──────────────────────────────────────────────────── */

type Phase =
  | { k: "loading" }
  | { k: "closed" }
  | { k: "setup" }
  | { k: "gate" }
  | { k: "search" }
  | { k: "room"; roomId: string; ticket?: string }
  | { k: "ended"; info: EndInfo }

export function ChatFlow() {
  const { boot, startGo } = useStore(app)
  const [phase, setPhase] = useState<Phase>({ k: "loading" })
  const next = new URLSearchParams(location.search).get("next")

  useEffect(() => {
    if (!boot) return
    let live = true
    ;(async () => {
      try {
        const r = await api<{ roomId: string | null }>("/v1/active-room")
        if (live && r.roomId) return setPhase({ k: "room", roomId: r.roomId })
      } catch {
        /* no session yet */
      }
      if (!live) return
      if (!boot.marketOpen) return setPhase({ k: "closed" })
      if (next && next.startsWith("/")) return hasSession() ? go(next, true) : setPhase({ k: "gate" })
      if (Date.now() - app.get().startGo < 15_000) return setPhase(hasSession() ? { k: "search" } : { k: "gate" })
      setPhase({ k: "setup" })
    })()
    return () => {
      live = false
    }
  }, [Boolean(boot)])

  useEffect(() => {
    if (phase.k === "setup" && Date.now() - startGo < 15_000) setPhase(hasSession() ? { k: "search" } : { k: "gate" })
  }, [startGo])

  useEffect(() => {
    document.title = phase.k === "room" ? "In a chat · 2UP" : "Chat · 2UP"
  }, [phase.k])

  const again = () => setPhase(hasSession() ? { k: "search" } : { k: "gate" })
  if (!boot || phase.k === "loading") return <section className="page center"><p className="muted pixel">Loading…</p></section>
  if (phase.k === "closed")
    return (
      <section className="page narrow center">
        <h1>Not open here yet</h1>
        <p className="lede">Chat isn't available in your region right now.</p>
        <A className="btn" href="/">Home</A>
      </section>
    )
  if (phase.k === "setup") return <StartSheet />
  if (phase.k === "gate") return <Gate onDone={() => (next && next.startsWith("/") ? go(next, true) : setPhase({ k: "search" }))} />
  if (phase.k === "search")
    return <Search onMatched={(roomId, ticket) => setPhase({ k: "room", roomId, ticket })} onRoom={(roomId) => setPhase({ k: "room", roomId })} onExpired={() => setPhase({ k: "gate" })} />
  if (phase.k === "room") return <RoomConn key={phase.roomId} roomId={phase.roomId} ticket={phase.ticket} onEnded={(info) => setPhase({ k: "ended", info })} />
  return <Ended info={phase.info} onAgain={again} />
}
