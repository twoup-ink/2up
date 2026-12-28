import { useEffect, useRef, useState } from "react"

import { ALL_FLAGS, api, BADGES, browserKey, contacts, lessMotion, liveContacts, passport, prefs } from "./api.ts"
import { checkMessage } from "../../server/filter.ts"
import { BRAND } from "./brand.ts"
import { freshKeys, lock, shared, type Shared, unlock } from "./e2e.ts"
import { PixelCanvas, Sprite } from "./pixel/PixelCanvas.tsx"
import { drawHero, drawLower, heroLayout, lowerLayout } from "./pixel/scenes.ts"
import { P1_PAL, P2_PAL, PLAYER, PLAYER_GIRL, RUNNER, RUNNER_PAL } from "./pixel/sprites.ts"
import { Heart } from "./shell.tsx"
import { daily, errText } from "./text.ts"
import { A, app, go, toast, useStore } from "./ui.tsx"

export interface LandingProps {
  /** Opens the start sheet (the same action as Start chatting anywhere else). */
  onStart: () => void
  online: number | null
}

/** Size of one art pixel: bigger art on bigger screens, so the scene reads the same. */
function unitFor(w: number) {
  return w >= 1800 ? 6 : w >= 1100 ? 5 : 4
}

interface Level {
  n: number
  name: string
  line: string
  details: string[]
}

const LEVELS: Level[] = [
  {
    n: 1,
    name: "Start a chat",
    line: "Press Start, pick what you like, and get paired with one person.",
    details: [
      "Press PRESS START at the top of this page, or Chat in the top bar.",
      "Choose Talk, Play or Practice a language. Interests and region are optional: pick up to five interests to meet someone who shares one.",
      "Tick \"I'm 18 or older\" and choose whether your partner sees your country flag. You're asked once a day.",
      "Wait a few seconds. A chime plays when someone is found and the chat opens by itself.",
    ],
  },
  {
    n: 2,
    name: "Say hello",
    line: "Type a message and press Enter. Next finds someone new.",
    details: [
      "Type in the box at the bottom and press Enter to send. Shift + Enter starts a new line.",
      "Answer the daily question at the top to break the ice. Both answers show once you've each picked.",
      "Press Next (or Esc twice) to meet someone else, or Leave to end the chat.",
      "Links and wallet addresses are not delivered. A note under your message tells you why.",
      "Someone being rude? Press Report, tick up to five messages, and keep the case number to follow it. Block stops you two from being paired again.",
    ],
  },
  {
    n: 3,
    name: "Play a game",
    line: "Tap Games, pick one of 18, and your partner gets an invite.",
    details: [
      "Tap Games above the chat and pick a game. The Games page lists all 18 with their rules.",
      "Your partner has 30 seconds to accept. The game then opens in the chat, and you can keep typing while you play.",
      "Tap Back to game if you closed it, or End game to stop. Wins add up across rematches.",
    ],
  },
  {
    n: 4,
    name: "Meet again",
    line: "Tap Meet again. If you both do, you find each other in Contacts.",
    details: [
      "After about ten messages and three minutes of chatting, a Meet again button appears above the chat. You can also choose it on the screen after the chat ends.",
      "Tap it. Your partner is only told if they tap it too.",
      "Open Contacts from the menu. Press Invite to chat now, or Suggest a time for later.",
      "A pass lasts 7 days and renews each time you really chat. Choose Save as contact after a return chat to keep each other for a year.",
    ],
  },
]

/** Element size in CSS pixels, kept up to date. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

/* ── the demo: the two players act out what the engine does ─────── */

interface Act {
  key: string
  name: string
  /** What the engine is doing in this act, in one plain sentence. */
  caption: string
  p1: string
  p2: string
}

const ACTS: Act[] = [
  { key: "match", name: "Match", caption: "One tap pairs you with one adult. No profile, no sign-up.", p1: "Anyone there?", p2: "Hi! I'm here." },
  { key: "question", name: "Question", caption: "You both answer, then the two answers show together.", p1: "Easy one.", p2: "I'd pick the other." },
  { key: "chat", name: "Chat", caption: "Text only. Links and wallet addresses never reach the other person.", p1: "Where are you from?", p2: "Guess!" },
  { key: "game", name: "Play", caption: "Try a round here. In a chat you invite with one tap and keep talking while you play.", p1: "Three in a row?", p2: "You're on." },
  { key: "meet", name: "Meet again", caption: "Only if you both say yes. No names or numbers are shared.", p1: "Same time tomorrow?", p2: "Yes!" },
]
const ACT_MS = 5200

/* ── a real round of Three in a row against the second player, right on the screen ── */

type Mark = "x" | "o" | null
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const winLine = (c: Mark[]) => LINES.find(([a, b, d]) => c[a] && c[a] === c[b] && c[a] === c[d]) ?? null

/** The second player's move: take a win, stop a loss, otherwise a sensible square. Now and then it slips. */
function reply(c: Mark[]): { cell: number; blocked: boolean } {
  const free = c.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0)
  const finish = (m: Mark) => free.find((i) => winLine(c.map((v, n) => (n === i ? m : v))))
  const win = finish("o")
  if (win !== undefined) return { cell: win, blocked: false }
  const block = finish("x")
  if (block !== undefined && Math.random() > 0.25) return { cell: block, blocked: true }
  const liked = [4, 0, 2, 6, 8].filter((i) => free.includes(i))
  const pool = liked.length && Math.random() > 0.2 ? liked : free
  return { cell: pool[Math.floor(Math.random() * pool.length)], blocked: false }
}

interface Round {
  cells: Mark[]
  /** Who won, a draw, or null while the round is on. */
  over: "x" | "o" | "draw" | null
  line: number[] | null
  thinking: boolean
  /** What the second player says about it. */
  say: string
  played: boolean
  score: [number, number]
  play: (i: number) => void
  again: () => void
}

function useRound(): Round {
  const [cells, setCells] = useState<Mark[]>(() => Array(9).fill(null))
  const [thinking, setThinking] = useState(false)
  const [say, setSay] = useState("Your move.")
  const [played, setPlayed] = useState(false)
  const [score, setScore] = useState<[number, number]>([0, 0])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const line = winLine(cells)
  const over = line ? (cells[line[0]] as "x" | "o") : cells.every(Boolean) ? "draw" : null

  const play = (i: number) => {
    if (over || thinking || cells[i]) return
    setPlayed(true)
    const mine = cells.map((v, n) => (n === i ? "x" : v)) as Mark[]
    setCells(mine)
    if (winLine(mine)) {
      setScore(([a, b]) => [a + 1, b])
      return setSay("Good game!")
    }
    if (mine.every(Boolean)) return setSay("A tie. Again?")
    setThinking(true)
    setSay("Hmm…")
    timer.current = setTimeout(() => {
      const r = reply(mine)
      const theirs = mine.map((v, n) => (n === r.cell ? "o" : v)) as Mark[]
      setCells(theirs)
      setThinking(false)
      if (winLine(theirs)) {
        setScore(([a, b]) => [a, b + 1])
        setSay("Got you!")
      } else if (theirs.every(Boolean)) setSay("A tie. Again?")
      else setSay(r.blocked ? "Blocked." : "Your move.")
    }, 700)
  }
  const again = () => {
    clearTimeout(timer.current)
    setCells(Array(9).fill(null))
    setThinking(false)
    setSay("Your move.")
  }
  return { cells, over, line, thinking, say, played, score, play, again }
}

function ActBody({ act, round }: { act: Act; round: Round }) {
  const boot = useStore(app).boot
  const q = daily(boot?.dailyQuestion)
  const at = (n: number) => ({ ["--d" as string]: `${n * 420}ms` })
  if (act.key === "match")
    return (
      <div className="act act-match">
        <span className="act-seat one pop" style={at(0)}>P1</span>
        <span className="act-link pop" style={at(2)} aria-hidden="true">
          <i /><i /><i /><i /><i />
        </span>
        <span className="act-seat two pop" style={at(1)}>P2</span>
        <p className="act-note pop" style={at(3)}>Matched · shared interest: Gaming</p>
      </div>
    )
  if (act.key === "question")
    return (
      <div className="act act-question">
        <p className="act-q">{q.q}</p>
        <div className="act-options">
          <span className="act-option pop-pick one" style={at(2)}>{q.a}</span>
          <span className="act-option pop-pick two" style={at(4)}>{q.b}</span>
        </div>
        <p className="act-note pop" style={at(6)}>Both picked: answers revealed</p>
      </div>
    )
  if (act.key === "chat")
    return (
      <div className="act act-chat">
        <p className="act-msg one pop" style={at(0)}>Where are you from?</p>
        <p className="act-msg two pop" style={at(2)}>Jakarta. You?</p>
        <p className="act-msg one held pop" style={at(4)}>
          <s>join my-coin.xyz</s>
        </p>
        <p className="act-note warn pop" style={at(5)}>Link held back. Not delivered.</p>
      </div>
    )
  if (act.key === "game") {
    const status = round.over === "x" ? "You win" : round.over === "o" ? "Player 2 wins" : round.over === "draw" ? "A tie" : round.thinking ? "Player 2 is thinking" : "Your move: pick a square"
    return (
      <div className="act act-game">
        <div className="act-board" role="group" aria-label="Three in a row board">
          {round.cells.map((v, i) => (
            <button
              key={i}
              type="button"
              className={`${v ?? ""} ${round.line?.includes(i) ? "won" : ""}`}
              disabled={Boolean(v) || Boolean(round.over) || round.thinking}
              aria-label={`Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}${v ? (v === "x" ? ", yours" : ", player 2") : ", empty"}`}
              onClick={() => round.play(i)}
            />
          ))}
        </div>
        <div className="act-side">
          <b>Three in a row</b>
          <span>1 of 18 games in every chat</span>
          <span className="act-status" aria-live="polite">{status}</span>
          <span className="act-score">You {round.score[0]} : {round.score[1]} Player 2</span>
        </div>
      </div>
    )
  }
  return (
    <div className="act act-meet">
      <span className="act-heart pop" style={at(1)}>
        <Heart full />
      </span>
      <span className="act-heart pop" style={at(3)}>
        <Heart full />
      </span>
      <p className="act-pass pop" style={at(5)}>
        <span>7-DAY PASS</span>
      </p>
      <p className="act-note pop" style={at(6)}>Saved in Contacts, on your device only</p>
    </div>
  )
}

/** Plays the acts in order. Stops for reduced motion, a hidden tab, or while the pointer rests on it. */
function useActs() {
  const [i, setI] = useState(0)
  const [held, setHeld] = useState(false)
  /** Once the visitor picks a tab or plays a square, the screen is theirs and stops changing by itself. */
  const [manual, setManual] = useState(false)
  const still = useStore(prefs).reduceMotion
  useEffect(() => {
    if (held || manual || still || lessMotion()) return
    const t = setInterval(() => !document.hidden && setI((n) => (n + 1) % ACTS.length), ACT_MS)
    return () => clearInterval(t)
  }, [held, manual, still])
  return { i, setHeld, show: (n: number) => (setI(n), setManual(true)), keep: () => setManual(true) }
}

/** True facts about how the engine works, each linking to where it is explained. */
/** The three places 2UP lives outside this site: key, what the link says to a screen reader and on hover, icon outline. */
const ELSEWHERE: ["x" | "npm" | "github", string, string][] = [
  ["x", "2UP on X", "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"],
  ["npm", "2up-chat on npm", "M0 7.334v8h6.666v1.332H12v-1.332h12v-8H0zm6.666 6.664H5.334v-4H3.999v4H1.335V8.667h5.331v5.331zm4 0v1.336H8.001V8.667h5.334v5.332h-2.669v-.001zm12.001 0h-1.33v-4h-1.336v4h-1.335v-4h-1.33v4h-2.671V8.667h8.002v5.331zM10.665 10H12v2.667h-1.335V10z"],
  ["github", "Source code on GitHub", "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"],
]

const FACTS: { big: string; text: string; href: string }[] = [
  { big: "1:1", text: "One partner at a time", href: "/about" },
  { big: "18", text: "Games inside the chat", href: "/games" },
  { big: "0", text: "Messages kept after a chat", href: "/privacy" },
  { big: "7 days", text: "Meet-again pass, if you both say yes", href: "/contacts" },
]

function Hero({ onStart }: { onStart: () => void }) {
  const [ref, size] = useSize<HTMLElement>()
  const UNIT = unitFor(size.w)
  const ground = heroLayout(Math.ceil(size.h / UNIT)).ground * UNIT
  const { i, setHeld, show, keep } = useActs()
  const act = ACTS[i]
  const round = useRound()
  /** While the visitor is in a round, they are player one and the second player answers their moves. */
  const playing = act.key === "game" && round.played

  return (
    <section ref={ref} className="hero" aria-labelledby="hero-title">
      <PixelCanvas key={UNIT} draw={drawHero} unit={UNIT} />
      <div className="hero-copy">
        <img className="hero-logo" src="/favicon.svg" alt="" />
        <h1 id="hero-title" className="display hero-name">{BRAND.name}</h1>
        <div className="hero-line">
          <p className="hero-sub">One stranger. One private text chat. 18 games for two.</p>
          <OpenSource className="hero-links" />
        </div>
      </div>
      {size.h > 0 && (
        <>
          <div
            className="stage"
            style={{ ["--ledge" as string]: `${size.h - ground}px`, ["--tall" as string]: `${24 * UNIT}px` }}
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <div className="stage-tabs" role="tablist" aria-label="What happens in a chat">
              {ACTS.map((a, n) => (
                <button key={a.key} type="button" role="tab" aria-selected={n === i} className={n === i ? "on" : undefined} onClick={() => show(n)}>
                  {a.name}
                </button>
              ))}
            </div>
            <div className="stage-screen" role="tabpanel" key={act.key} onPointerDown={act.key === "game" ? keep : undefined} onKeyDown={act.key === "game" ? keep : undefined}>
              <ActBody act={act} round={round} />
            </div>
            {act.key === "game" && round.over ? (
              <p className="stage-caption stage-actions">
                <button type="button" className="stage-link" onClick={round.again}>
                  Play again
                </button>
                <button type="button" className="stage-link strong" onClick={onStart}>
                  Play a real person
                </button>
              </p>
            ) : (
              <p className="stage-caption">{act.caption}</p>
            )}
          </div>
          <div className="player p1" style={{ top: ground - 24 * UNIT }}>
            {!playing && (
              <p className="bubble pop" key={act.key} style={{ ["--d" as string]: "200ms" }}>
                {act.p1}
              </p>
            )}
            <Sprite frames={[PLAYER]} pal={P1_PAL} unit={UNIT} className="bob" />
            <p className="seat">
              <b>1UP</b> you
            </p>
          </div>
          <div className="player p2" style={{ top: ground - 24 * UNIT }}>
            {playing ? (
              <p className="bubble right" aria-live="polite">
                {round.say}
              </p>
            ) : (
              <p className="bubble right pop" key={act.key} style={{ ["--d" as string]: "1100ms" }}>
                {act.p2}
              </p>
            )}
            <Sprite frames={[PLAYER_GIRL]} pal={P2_PAL} unit={UNIT} flip className="bob late" />
            <p className="seat">
              <b>2UP</b> a stranger
            </p>
          </div>
        </>
      )}
      <ul className="facts">
        {FACTS.map((f) => (
          <li key={f.big}>
            <A href={f.href} className="fact">
              <b>{f.big}</b>
              <span>{f.text}</span>
            </A>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Levels({ onStart }: { onStart: () => void }) {
  const [ref, size] = useSize<HTMLElement>()
  const UNIT = unitFor(size.w)
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState<Level | null>(null)
  const [runX, setRunX] = useState(0)
  const [facing, setFacing] = useState<1 | -1>(1)
  const dialog = useRef<HTMLDialogElement>(null)
  const cards = useRef<(HTMLButtonElement | null)[]>([])

  // the card nearest the middle of the screen is the active level
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i))
      },
      { rootMargin: "-45% 0px -45% 0px" },
    )
    cards.current.forEach((c) => c && io.observe(c))
    return () => io.disconnect()
  }, [])

  // the runner crosses the bridge as the section scrolls past
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let last = 0
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        const t = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height * 0.6)))
        setFacing(t >= last ? 1 : -1)
        last = t
        setRunX(t)
      })
    }
    onScroll()
    addEventListener("scroll", onScroll, { passive: true })
    return () => {
      removeEventListener("scroll", onScroll)
      cancelAnimationFrame(raf)
    }
  }, [ref])

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  const lw = Math.ceil(size.w / UNIT), lh = Math.ceil(size.h / UNIT)
  const { bridge, bridgeX } = lowerLayout(lw, lh)
  const runFrom = (bridgeX + 4) * UNIT
  const runTo = Math.max(runFrom, size.w - 16 * UNIT - 12)

  return (
    <section ref={ref} className="levels" aria-labelledby="levels-title">
      <PixelCanvas key={UNIT} draw={drawLower} unit={UNIT} />
      <h2 id="levels-title" className="display levels-title">
        <span>How do you</span>
        <span>use it?</span>
      </h2>
      <ol className="level-list" style={{ ["--fill" as string]: `${((active + 1) / LEVELS.length) * 100}%` }}>
        {LEVELS.map((l, i) => (
          <li key={l.n} className={`level-slot ${i % 2 ? "left" : "right"}`}>
            <button
              type="button"
              ref={(el) => {
                cards.current[i] = el
              }}
              data-i={i}
              className={`card level-card ${active === i ? "is-active" : ""}`}
              aria-haspopup="dialog"
              onClick={() => setOpen(l)}
            >
              <span className="level-name">
                Step {l.n} — {l.name}
              </span>
              <span className="level-line">{l.line}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="level-pips" aria-hidden="true">
        <span>
          STEP {active + 1}/{LEVELS.length}
        </span>
        {LEVELS.map((l, i) => (
          <i key={l.n} className={i <= active ? "on" : undefined} />
        ))}
      </div>
      {size.h > 0 && (
        <div className="runner" style={{ top: bridge * UNIT - 22 * UNIT, transform: `translateX(${runFrom + (runTo - runFrom) * runX}px)` }}>
          <Sprite frames={RUNNER} pal={RUNNER_PAL} unit={UNIT} fps={7} flip={facing < 0} />
        </div>
      )}
      <dialog ref={dialog} className="card level-dialog" aria-labelledby="level-dialog-title" onClose={() => setOpen(null)} onClick={(e) => e.target === dialog.current && setOpen(null)}>
        {open && (
          <>
            <p className="level-dialog-kicker">
              Step {open.n} of {LEVELS.length}
            </p>
            <h3 id="level-dialog-title">{open.name}</h3>
            <ul>
              {open.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            <div className="row">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setOpen(null)
                  onStart()
                }}
              >
                Start chatting
              </button>
              <button type="button" className="btn ghost" onClick={() => setOpen(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  )
}

/* ── side panels: today's question, and what this device remembers ── */

interface DailyView {
  questionId: string
  nextAt: number
  mine: "a" | "b" | null
  share?: { a: number; b: number }
  answers?: number | null
}

/** "5h 12m" until the next question. */
function untilNext(at: number, now: number) {
  const m = Math.max(0, Math.ceil((at - now) / 60_000))
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

/**
 * Today's question, open to everyone. Answer it here and see how everybody else split;
 * it is the same question you and your partner answer at the start of a chat.
 */
function TodayPanel() {
  const [v, setV] = useState<DailyView | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let live = true
    const load = () =>
      api<DailyView>("/v1/daily", { bk: browserKey() })
        .then((r) => live && setV(r))
        .catch(() => {})
    load()
    // totals move as others answer; the clock runs to the next question
    const t = setInterval(() => {
      setNow(Date.now())
      if (!document.hidden) load()
    }, 30_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [])
  const q = daily(v?.questionId)
  const answer = async (choice: "a" | "b") => {
    setBusy(true)
    try {
      setV(await api<DailyView>("/v1/daily/answer", { bk: browserKey(), choice }))
    } catch (e) {
      toast(errText(e))
    }
    setBusy(false)
  }
  return (
    <section className="side-panel card side-left" aria-labelledby="today-title">
      <h2 id="today-title" className="side-title">Today's question</h2>
      {!v ? (
        <p className="side-foot">Loading…</p>
      ) : (
        <>
          <p className="today-q">{q.q}</p>
          {v.mine && v.share ? (
            <ul className="today-result" aria-label="How everyone answered">
              {(["a", "b"] as const).map((k) => (
                <li key={k} className={v.mine === k ? "mine" : undefined}>
                  <span className="today-bar" style={{ width: `${v.share![k]}%` }} aria-hidden="true" />
                  <span className="today-label">
                    {q[k]}
                    {v.mine === k && <em>you</em>}
                  </span>
                  <b>{v.share![k]}%</b>
                </li>
              ))}
            </ul>
          ) : (
            <div className="today-pick">
              {(["a", "b"] as const).map((k) => (
                <button key={k} type="button" className="today-option" disabled={busy} onClick={() => answer(k)}>
                  {q[k]}
                </button>
              ))}
            </div>
          )}
          <p className="side-foot">
            {v.mine ? (v.answers ? `${v.answers} answers today. ` : "How everyone answered today. ") : "Pick one to see how everyone answered. "}
            Next question in {untilNext(v.nextAt, now)}.
          </p>
        </>
      )}
    </section>
  )
}

/** What this browser has collected so far, with the pages that show it in full. */
function DevicePanel() {
  const p = useStore(passport)
  const saved = liveContacts(useStore(contacts).items).length
  const [room, setRoom] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api<{ roomId: string | null }>("/v1/active-room")
      .then((r) => live && setRoom(r.roomId))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const rows: [string, string, string][] = [
    ["Chats", String(p.chats), "/passport"],
    ["Flags", `${p.flags.length} / ${ALL_FLAGS}`, "/passport"],
    ["Badges", `${p.badges.length} / ${BADGES.length}`, "/passport"],
    ["Contacts", String(saved), "/contacts"],
  ]
  return (
    <section className="side-panel card side-right" aria-labelledby="device-title">
      <h2 id="device-title" className="side-title">Your save file</h2>
      <ul className="save-list">
        {rows.map(([label, value, href]) => (
          <li key={label}>
            <A href={href} className="save-row">
              <span>{label}</span>
              <i aria-hidden="true" />
              <b>{value}</b>
            </A>
          </li>
        ))}
      </ul>
      {room ? (
        <button type="button" className="btn small sky side-resume" onClick={() => go("/chat")}>
          Back to your chat
        </button>
      ) : (
        <p className="side-foot">Kept in this browser only, never on the site.</p>
      )}
    </section>
  )
}

/** Links to the project's X account, npm package and source code, labelled as open source. */
function OpenSource({ className }: { className: string }) {
  return (
    <nav className={className} aria-label="2UP is open source">
      <span>Open source</span>
      {ELSEWHERE.map(([k, label, d]) => (
        <a key={k} href={BRAND.links[k]} target="_blank" rel="noreferrer" aria-label={label} title={label}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
        </a>
      ))}
    </nav>
  )
}

/* ── what the server sees: the chat's own lock, run on this page ────
   Two key pairs are made in this tab (you, and a stand-in partner) with the same code a chat uses.
   Whatever is typed is locked with it, shown as the bytes that would travel, and opened again. */

const WIRE_MAX = 80

function Wire() {
  const [text, setText] = useState("See you on the rooftop at eight")
  const [sides, setSides] = useState<{ you: Shared; partner: Shared } | null>(null)
  const [sent, setSent] = useState<{ box: string; read: string | null } | null>(null)
  const check = checkMessage(text, WIRE_MAX)

  useEffect(() => {
    let live = true
    void (async () => {
      const [a, b] = [await freshKeys(), await freshKeys()]
      const [you, partner] = [await shared(a, b.pub), await shared(b, a.pub)]
      if (live) setSides({ you, partner })
    })().catch(() => {})
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!sides || !check.ok) return setSent(null)
    let live = true
    void (async () => {
      const { box } = await lock(sides.you.secret, check.text)
      const got = await unlock(sides.partner.secret, box)
      if (live) setSent({ box, read: got?.text ?? null })
    })()
    return () => {
      live = false
    }
  }, [sides, check.ok, check.text])

  const held = !check.ok && check.reason !== "empty"
  return (
    <section className="wire" aria-labelledby="wire-title">
      <div className="wire-in">
        <h2 id="wire-title" className="display wire-title">What does the server see?</h2>
        <p className="wire-lede">Type a message. This page locks it with the same code a chat uses and shows the exact bytes that would pass through 2UP.</p>
        <div className="wire-row">
          <div className="card wire-side">
            <label className="wire-label" htmlFor="wire-input">You type</label>
            <input id="wire-input" className="wire-input" value={text} maxLength={WIRE_MAX} autoComplete="off" spellCheck={false} onChange={(e) => setText(e.target.value)} />
            <p className="wire-note">Locked in your browser before it leaves.</p>
          </div>
          <span className="wire-arrow" aria-hidden="true">▶</span>
          <div className="wire-screen" aria-live="polite">
            <span className="wire-label">The server gets</span>
            {sent ? (
              <>
                <code className="wire-bytes">{sent.box}</code>
                <p className="wire-note">{atob(sent.box).length} locked bytes. It passes them on, cannot open them, and keeps nothing.</p>
              </>
            ) : (
              <p className="wire-note wire-empty">{held ? "Nothing. Links and wallet addresses are stopped in your browser and never sent." : sides ? "Nothing yet. Type a message to lock." : "Making two keys…"}</p>
            )}
          </div>
          <span className="wire-arrow" aria-hidden="true">▶</span>
          <div className="card wire-side">
            <span className="wire-label">Your partner reads</span>
            <p className="wire-read">{sent?.read ?? "…"}</p>
            <p className="wire-note">Opened with a key only the two of you hold.</p>
          </div>
        </div>
        <p className="wire-foot">
          Here both keys live in this tab so you can watch every side. In a chat the second key is in your partner's browser, and both screens show safety code{" "}
          <b>{sides ? sides.you.code : "··· ···"}</b>: the same number means nobody sits in between.{" "}
          <a href={`${BRAND.links.github}/blob/main/web/src/e2e.ts`} target="_blank" rel="noreferrer">Read the code that does this</a>
        </p>
      </div>
    </section>
  )
}

export function Landing({ onStart }: LandingProps) {
  return (
    <div className="landing">
      <Hero onStart={onStart} />
      <div className="side-panels">
        <TodayPanel />
        <DevicePanel />
      </div>
      {/* in the open sky left of the right-hand sign: where the code and the project live */}
      <OpenSource className="hero-links side-plaque" />
      <Levels onStart={onStart} />
      <Wire />
    </div>
  )
}
