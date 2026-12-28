import { type ReactNode, useState } from "react"

import type { Game, Seat, Series } from "./api.ts"
import { useOpened } from "./gamecrypt.ts"
import { CITY_CLUES, GAMES, icon, ITEMS, MOVE_ERR, errText, t } from "./text.ts"
import { toast } from "./ui.tsx"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type V = Record<string, any>
type Move = (m: unknown) => Promise<{ ok: boolean; code?: string }>
interface P {
  v: V
  me: Seat
  mv: Move
  done: boolean
}

export const LANGUAGE_GAMES = ["G10", "G13", "G14", "G15", "G17", "G18"]
export const GROUPS: [string, string, string[]][] = [
  ["board", "Board games", ["G01", "G02", "G03", "G04", "G05", "G06"]],
  ["hidden", "Hidden choices", ["G07", "G08", "G09"]],
  ["conversation", "Conversation games", ["G10", "G11", "G12", "G13", "G14", "G15"]],
  ["original", "Originals", ["G16", "G17", "G18"]],
]
export const gameInfo = (id: string) => GAMES.find((g) => g.id === id)!

const other = (s: Seat): Seat => (s === 0 ? 1 : 0)
const who = (x: number | null | undefined, me: Seat) => (x === null || x === undefined ? "" : x === me ? "me" : "them")

/* ── picker ────────────────────────────────────────────────────── */

export function GamePicker({ languageOk, busy, recent, series, onPick }: { languageOk: boolean; busy: boolean; recent: string[]; series: Series; onPick: (id: string) => void }) {
  const card = (id: string) => {
    const g = gameInfo(id)
    if (!g) return null
    const blocked = LANGUAGE_GAMES.includes(id) && !languageOk
    const s = series[id]
    return (
      <button key={id} className="btn game-card" disabled={busy || blocked} onClick={() => onPick(id)}>
        <span className="game-name">{g.en}{s ? <span className="muted"> · {s[0] + s[1]} played</span> : null}</span>
        <span className="game-rule">{blocked ? "Needs a shared language" : g.rule}</span>
      </button>
    )
  }
  const rec = recent.filter((id) => gameInfo(id))
  return (
    <div className="picker">
      {busy && <p className="banner">Finish or end the current game first.</p>}
      {rec.length > 0 && (
        <>
          <h3>Played recently</h3>
          <div className="game-grid">{rec.map(card)}</div>
        </>
      )}
      {GROUPS.map(([k, name, ids]) => (
        <div key={k}>
          <h3>{name}</h3>
          <div className="game-grid">{ids.map(card)}</div>
        </div>
      ))}
    </div>
  )
}

/* ── sheet around every game ───────────────────────────────────── */

function outcomeText(g: Game): string | null {
  const o = g.outcome
  if (!o?.done) return g.done ? "Game ended early." : null
  if (o.coop === "win") return "You did it together!"
  if (o.coop === "lose") return "So close. Want another go?"
  if (o.coop === "done") return `Finished${typeof o.score === "number" ? ` · score ${o.score}` : ""}`
  if (o.winner === null) return "It's a draw."
  return o.winner === g.seat ? "You won!" : "Your partner won."
}

export function GameSheet({ game: locked, secret, series, me, move, onEnd, onAgain, onOther, onHide }: { game: Game; secret: CryptoKey | null; series: [number, number] | null; me: Seat; move: Move; onEnd: () => void; onAgain: () => void; onOther: () => void; onHide: () => void }) {
  // words typed in a game arrive locked; they are opened here, in this browser
  const game = useOpened(locked, secret)
  const Body = BODIES[game.type]
  const mv: Move = async (m) => {
    const r = await move(m)
    if (!r.ok && r.code && r.code !== "STALE_VERSION") toast(MOVE_ERR[r.code] ?? errText(r.code))
    return r
  }
  const res = outcomeText(game)
  return (
    <div className={`card game g-${game.type.toLowerCase()} ${game.done ? "ended" : ""}`} aria-label={t(game.type)}>
      <div className="game-head">
        <h3>{t(game.type)}</h3>
        {series && <span className="muted small">Series: you {series[me]} · partner {series[other(me)]}</span>}
        <div className="row tight">
          {!game.done && <button className="btn small ghost" onClick={() => confirm("End this game for both of you?") && onEnd()}>End game</button>}
          <button className="btn small ghost" onClick={onHide}>Hide</button>
        </div>
      </div>
      <div className="game-body">{Body ? <Body v={game.view} me={me} mv={mv} done={game.done} /> : null}</div>
      {game.done && (
        <div className="game-end">
          <p className="pixel"><b>{res}</b></p>
          <div className="row">
            <button className="btn small primary" onClick={onAgain}>Play again</button>
            <button className="btn small" onClick={onOther}>Other games</button>
            <button className="btn small ghost" onClick={onHide}>Back to chat</button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ── small shared pieces ───────────────────────────────────────── */

function Turn({ v, me, done, turn, both }: { v?: V; me: Seat; done: boolean; turn?: number | null; both?: boolean; children?: ReactNode }) {
  if (done) return null
  const tt = turn ?? v?.turn
  if (both) return <p className="turn">Both choose, then it's revealed.</p>
  return <p className={`turn ${tt === me ? "mine" : ""}`}>{tt === me ? "Your turn" : "Your partner's turn"}</p>
}

function Locks({ mine, theirs, done }: { mine: boolean; theirs: boolean; done: boolean }) {
  if (done) return null
  return (
    <p className="locks small">
      <span className={mine ? "good" : "muted"}>You: {mine ? "locked in" : "choosing…"}</span>
      <span className={theirs ? "good" : "muted"}>Partner: {theirs ? "locked in" : "choosing…"}</span>
    </p>
  )
}

function Score({ a, b, label = "" }: { a: number; b: number; label?: string }) {
  return (
    <p className="score small">
      <span><i className="seat-dot me" /> You {a}{label}</span>
      <span><i className="seat-dot them" /> Partner {b}{label}</span>
    </p>
  )
}

function Pips({ total, results }: { total: number; results: (boolean | null)[] }) {
  return (
    <div className="pips" aria-label={`${results.length} of ${total} rounds`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < results.length ? (results[i] === true ? "good" : results[i] === false ? "bad" : "done") : i === results.length ? "now" : ""} />
      ))}
    </div>
  )
}

function TextMove({ placeholder, max, onSend, label, disabled }: { placeholder: string; max: number; onSend: (s: string) => Promise<{ ok: boolean }>; label: string; disabled?: boolean }) {
  const [s, setS] = useState("")
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="row text-move"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!s.trim()) return
        setBusy(true)
        const r = await onSend(s.trim())
        setBusy(false)
        if (r.ok) setS("")
      }}
    >
      <input type="text" value={s} maxLength={max} placeholder={placeholder} aria-label={label} disabled={disabled || busy} onChange={(e) => setS(e.target.value)} />
      <button className="btn small primary" disabled={disabled || busy || !s.trim()}>{label}</button>
    </form>
  )
}

/* ── G01 Three in a row ────────────────────────────────────────── */

const SHAPE = ["✕", "◯"]
const G01 = ({ v, me, mv, done }: P) => (
  <>
    <Turn v={v} me={me} done={done} />
    <p className="muted small">You play {SHAPE[me]}.</p>
    <div className="board b3">
      {(v.b as (Seat | null)[]).map((c, i) => (
        <button key={i} className={`cell ${who(c, me)} ${v.line.includes(i) ? "win" : ""}`} disabled={done || c !== null || v.turn !== me} onClick={() => mv({ cell: i })} aria-label={`Square ${i + 1}${c === null ? "" : c === me ? ", yours" : ", partner's"}`}>
          {c === null ? "" : SHAPE[c]}
        </button>
      ))}
    </div>
  </>
)

/* ── G02 Gravity four ──────────────────────────────────────────── */

const G02 = ({ v, me, mv, done }: P) => {
  const cols = v.cols as Seat[][]
  const won = (c: number, r: number) => (v.line as [number, number][]).some(([x, y]) => x === c && y === r)
  return (
    <>
      <Turn v={v} me={me} done={done} />
      <div className="board b7c" role="grid">
        {Array.from({ length: 7 }, (_, c) => (
          <button key={c} className="col" disabled={done || v.turn !== me || cols[c].length >= 6} onClick={() => mv({ col: c })} aria-label={`Drop in column ${c + 1}`}>
            {Array.from({ length: 6 }, (_, k) => {
              const r = 5 - k
              const x = cols[c][r]
              return <span key={r} className={`slot ${who(x, me)} ${won(c, r) ? "win" : ""}`} />
            })}
          </button>
        ))}
      </div>
    </>
  )
}

/* ── G03 Dots and boxes ────────────────────────────────────────── */

const G03 = ({ v, me, mv, done }: P) => {
  const edges = v.edges as (Seat | null)[]
  const boxes = v.boxes as (Seat | null)[]
  const cells: ReactNode[] = []
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 7; x++) {
      const key = `${x}-${y}`
      if (y % 2 === 0 && x % 2 === 0) cells.push(<span key={key} className="db-dot" />)
      else if (y % 2 === 0) {
        const e = (y / 2) * 3 + (x - 1) / 2
        cells.push(<button key={key} className={`db-edge h ${who(edges[e], me)}`} disabled={done || edges[e] !== null || v.turn !== me} onClick={() => mv({ edge: e })} aria-label={`Line ${e + 1}`} />)
      } else if (x % 2 === 0) {
        const e = 12 + ((y - 1) / 2) * 4 + x / 2
        cells.push(<button key={key} className={`db-edge v ${who(edges[e], me)}`} disabled={done || edges[e] !== null || v.turn !== me} onClick={() => mv({ edge: e })} aria-label={`Line ${e + 1}`} />)
      } else {
        const b = ((y - 1) / 2) * 3 + (x - 1) / 2
        cells.push(<span key={key} className={`db-box ${who(boxes[b], me)}`}>{boxes[b] === null ? "" : boxes[b] === me ? "You" : "P2"}</span>)
      }
    }
  return (
    <>
      <Turn v={v} me={me} done={done} />
      <Score a={v.score[me]} b={v.score[other(me)]} label=" boxes" />
      <div className="dots-board">{cells}</div>
      <p className="muted small">Close a box and you go again.</p>
    </>
  )
}

/* ── G04 Disc reversal ─────────────────────────────────────────── */

const G04 = ({ v, me, mv, done }: P) => {
  const b = v.b as (Seat | null)[]
  const mine = v.turn === me && !done
  return (
    <>
      <Turn v={v} me={me} done={done} />
      <Score a={b.filter((x) => x === me).length} b={b.filter((x) => x === other(me)).length} label=" discs" />
      {v.passed && !done && <p className="small">{v.turn === me ? "Your partner had no move, so it's you again." : "You had no move, so your partner goes again."}</p>}
      <div className="board b6">
        {b.map((c, i) => (
          <button key={i} className={`cell ${mine && v.legal[i] ? "legal" : ""}`} disabled={!mine || !v.legal[i]} onClick={() => mv({ cell: i })} aria-label={`Square ${i + 1}`}>
            {c !== null && <span className={`disc ${who(c, me)}`} />}
          </button>
        ))}
      </div>
      {mine && <p className="muted small">Marked squares are the moves you can make.</p>}
    </>
  )
}

/* ── G05 Last stone ────────────────────────────────────────────── */

const G05 = ({ v, me, mv, done }: P) => {
  const piles = v.piles as number[]
  const can = !done && v.turn === me
  return (
    <>
      <Turn v={v} me={me} done={done} />
      <p className="muted small">Click a stone to take it and every stone to its right. Whoever takes the last stone loses.</p>
      <div className="piles">
        {piles.map((n, p) => (
          <div key={p} className="pile">
            <span className="label">Pile {p + 1} · {n}</span>
            <div className="stones">
              {Array.from({ length: n }, (_, j) => (
                <button key={j} className="stone" disabled={!can} onClick={() => mv({ pile: p, count: n - j })} aria-label={`Take ${n - j} from pile ${p + 1}`} title={`Take ${n - j}`} />
              ))}
              {n === 0 && <span className="muted small">empty</span>}
            </div>
          </div>
        ))}
      </div>
      {v.loser !== null && <p className="small">{v.loser === me ? "You took the last stone." : "Your partner took the last stone."}</p>}
    </>
  )
}

/* ── G06 Memory pairs ──────────────────────────────────────────── */

const FACES = ["★", "♥", "♦", "♣", "♠", "☀", "☂", "♪", "✿", "☾"]
const G06 = ({ v, me, mv, done }: P) => (
  <>
    <Turn v={v} me={me} done={done} />
    <Score a={v.score[me]} b={v.score[other(me)]} label=" pairs" />
    <div className="board b5">
      {(v.cards as (number | null)[]).map((f, i) => {
        const owner = v.owner[i] as Seat | null
        const miss = (v.lastMiss as number[]).includes(i)
        return (
          <button key={i} className={`card-tile ${f === null ? "down" : "up"} ${who(owner, me)} ${miss ? "miss" : ""}`} disabled={done || v.turn !== me || owner !== null || (v.up as number[]).includes(i)} onClick={() => mv({ card: i })} aria-label={f === null ? `Card ${i + 1}, face down` : `Card ${i + 1}, ${f + 1}`}>
            {f === null ? "" : FACES[f] ?? f}
          </button>
        )
      })}
    </div>
  </>
)

/* ── G07 Hand signs ────────────────────────────────────────────── */

const SIGNS: [string, string][] = [["rock", "Rock"], ["paper", "Paper"], ["scissors", "Scissors"]]
const signName = (s: string) => SIGNS.find((x) => x[0] === s)?.[1] ?? s
const G07 = ({ v, me, mv, done }: P) => (
  <>
    <Score a={v.score[me]} b={v.score[other(me)]} />
    <Locks mine={Boolean(v.mine)} theirs={v.theirsLocked} done={done} />
    {!done && (
      <div className="row">
        {SIGNS.map(([k, name]) => (
          <button key={k} className={`btn ${v.mine === k ? "primary" : ""}`} disabled={Boolean(v.mine)} onClick={() => mv({ sign: k })}>{name}</button>
        ))}
      </div>
    )}
    {(v.history as [string, string][]).length > 0 && (
      <ol className="log small">
        {(v.history as [string, string][]).map((h, i) => (
          <li key={i}>You {signName(h[me])} · partner {signName(h[other(me)])}{h[0] === h[1] ? " · tie" : ""}</li>
        ))}
      </ol>
    )}
  </>
)

/* ── G08 Hidden grid ───────────────────────────────────────────── */

const SHIPS = [4, 3, 2]
function shipCells(start: number, len: number, across: boolean): number[] | null {
  const x = start % 7, y = Math.floor(start / 7)
  if (across ? x + len > 7 : y + len > 7) return null
  return Array.from({ length: len }, (_, k) => (across ? start + k : start + k * 7))
}
function randomLayout(): number[][] {
  for (;;) {
    const used = new Set<number>()
    const out: number[][] = []
    for (const len of SHIPS) {
      for (let tries = 0; tries < 100; tries++) {
        const c = shipCells(Math.floor(Math.random() * 49), len, Math.random() < 0.5)
        if (c && c.every((x) => !used.has(x))) {
          c.forEach((x) => used.add(x))
          out.push(c)
          break
        }
      }
    }
    if (out.length === SHIPS.length) return out
  }
}

function Placement({ mv }: { mv: Move }) {
  const [ships, setShips] = useState<number[][]>([])
  const [across, setAcross] = useState(true)
  const used = new Set(ships.flat())
  const next = SHIPS[ships.length]
  const place = (i: number) => {
    if (next === undefined) return
    const c = shipCells(i, next, across)
    if (!c || c.some((x) => used.has(x))) return toast("That line doesn't fit there.")
    setShips([...ships, c])
  }
  return (
    <>
      <p className="small">{next !== undefined ? `Place your line of ${next}. Click its first square.` : "All three lines are placed."}</p>
      <div className="board b7">
        {Array.from({ length: 49 }, (_, i) => (
          <button key={i} className={`cell ${used.has(i) ? "ship" : ""}`} disabled={next === undefined || used.has(i)} onClick={() => place(i)} aria-label={`Square ${i + 1}`} />
        ))}
      </div>
      <div className="row">
        <button className="btn small" onClick={() => setAcross(!across)} disabled={next === undefined}>Direction: {across ? "across" : "down"}</button>
        <button className="btn small" onClick={() => setShips(ships.slice(0, -1))} disabled={!ships.length}>Undo</button>
        <button className="btn small" onClick={() => setShips(randomLayout())}>Random</button>
        <button className="btn small primary" disabled={ships.length !== 3} onClick={() => mv({ type: "place", ships: ships.map((cells) => ({ cells })) })}>Lock layout</button>
      </div>
    </>
  )
}

const G08 = ({ v, me, mv, done }: P) => {
  const ready = v.ready as [boolean, boolean]
  const mine = v.myLayout as { cells: number[] }[] | null
  if (!mine && !done) return (<><p className="turn mine">Hide your three lines</p><Placement mv={mv} /></>)
  const myCells = new Set((mine ?? []).flatMap((s) => s.cells))
  const theirShots = new Set(v.theirShots as number[])
  const shots = new Map((v.myShots as { c: number; hit: boolean }[]).map((s) => [s.c, s.hit]))
  const sunk = new Set((v.sunkTheirs as { cells: number[] }[]).flatMap((s) => s.cells))
  const revealTheirs = new Set(((v.reveal?.[other(me)] ?? []) as { cells: number[] }[]).flatMap((s) => s.cells))
  const both = ready[0] && ready[1]
  const hits = (v.myShots as { hit: boolean }[]).filter((s) => s.hit).length
  const hitsOnMe = [...theirShots].filter((c) => myCells.has(c)).length
  return (
    <>
      {!both ? <p className="turn">Waiting for your partner to hide their lines…</p> : <Turn v={v} me={me} done={done} />}
      <Score a={hits} b={hitsOnMe} label=" of 9 hits" />
      <div className="two-boards">
        <div>
          <span className="label">Their grid · click to uncover</span>
          <div className="board b7">
            {Array.from({ length: 49 }, (_, i) => {
              const s = shots.get(i)
              return <button key={i} className={`cell ${s === true ? "hit" : s === false ? "miss" : ""} ${sunk.has(i) ? "sunk" : ""} ${revealTheirs.has(i) && s === undefined ? "ship" : ""}`} disabled={done || !both || v.turn !== me || s !== undefined} onClick={() => mv({ type: "shoot", cell: i })} aria-label={`Their square ${i + 1}`}>{s === true ? "●" : s === false ? "·" : ""}</button>
            })}
          </div>
        </div>
        <div>
          <span className="label">Your grid</span>
          <div className="board b7 small-board">
            {Array.from({ length: 49 }, (_, i) => (
              <span key={i} className={`cell ${myCells.has(i) ? "ship" : ""} ${theirShots.has(i) ? (myCells.has(i) ? "hit" : "miss") : ""}`}>{theirShots.has(i) ? (myCells.has(i) ? "●" : "·") : ""}</span>
            ))}
          </div>
        </div>
      </div>
      <p className="muted small">A hit lets you go again.</p>
    </>
  )
}

/* ── G09 Number race ───────────────────────────────────────────── */

const HINT: Record<string, string> = { higher: "higher", lower: "lower", correct: "correct" }
function NumberInput({ label, onSend, disabled }: { label: string; onSend: (n: number) => Promise<{ ok: boolean }>; disabled?: boolean }) {
  const [s, setS] = useState("")
  const n = Number(s)
  const ok = Number.isInteger(n) && n >= 1 && n <= 100
  return (
    <form className="row text-move" onSubmit={async (e) => { e.preventDefault(); if (ok && (await onSend(n)).ok) setS("") }}>
      <input type="number" min={1} max={100} value={s} onChange={(e) => setS(e.target.value)} aria-label="Number from 1 to 100" placeholder="1–100" disabled={disabled} />
      <button className="btn small primary" disabled={!ok || disabled}>{label}</button>
    </form>
  )
}
const G09 = ({ v, me, mv, done }: P) => {
  const ready = v.ready as [boolean, boolean]
  const mineG = v.guesses[me] as { n: number; hint: string }[]
  const theirG = v.guesses[other(me)] as { n: number; hint: string }[]
  const solved = v.solved as [number | null, number | null]
  if (v.mySecret === null && !done)
    return (<><p className="turn mine">Lock a secret number</p><p className="muted small">Your partner will try to guess it.</p><NumberInput label="Lock" onSend={(n) => mv({ type: "lock", n })} /></>)
  const both = ready[0] && ready[1]
  return (
    <>
      <p className="small">Your secret: <b>{v.mySecret}</b></p>
      {!both ? <p className="turn">Waiting for your partner to lock a number…</p> : solved[me] !== null && !done ? <p className="turn">You found it in {solved[me]}. Your partner is still guessing.</p> : <Turn v={v} me={me} done={done} />}
      {both && !done && solved[me] === null && <NumberInput label="Guess" disabled={v.turn !== me} onSend={(n) => mv({ type: "guess", n })} />}
      <div className="two-cols small">
        <div>
          <span className="label">Your guesses</span>
          <ol className="log">{mineG.map((g, i) => <li key={i}>{g.n} · {HINT[g.hint]}</li>)}</ol>
        </div>
        <div>
          <span className="label">Partner's guesses</span>
          <ol className="log">{theirG.map((g, i) => <li key={i}>{g.n} · {HINT[g.hint]}</li>)}</ol>
        </div>
      </div>
      {v.reveal && <p className="small">Their number was <b>{v.reveal[other(me)]}</b>.</p>}
    </>
  )
}

/* ── G10 Emoji clues ───────────────────────────────────────────── */

const G10 = ({ v, me, mv, done }: P) => {
  const giver = v.giver === me
  return (
    <>
      <Pips total={6} results={v.results} />
      {!done && <p className={`turn ${(giver && !v.clue) || (!giver && v.clue) ? "mine" : ""}`}>{giver ? "You give the clue this round" : "You guess this round"}</p>}
      {!done && giver && !v.sceneChosen && (
        <>
          <p className="small">Pick a scene to describe:</p>
          <div className="stack">{(v.offered as string[]).map((s) => <button key={s} className="btn small" onClick={() => mv({ type: "scene", scene: s })}>{t(s)}</button>)}</div>
        </>
      )}
      {!done && giver && v.sceneChosen && !v.clue && (
        <>
          <p className="small">Your scene: <b>{t(v.scene)}</b></p>
          <TextMove placeholder="Up to 5 emoji" max={40} label="Send clue" onSend={(s) => mv({ type: "clue", text: s })} />
        </>
      )}
      {!done && giver && v.clue && <p className="small">Clue sent: <span className="emoji">{v.clue}</span>. Waiting for a guess…</p>}
      {!done && !giver && !v.clue && <p className="muted small">Your partner is choosing a scene and writing a clue…</p>}
      {!done && !giver && v.clue && (
        <>
          <p className="emoji big">{v.clue}</p>
          <div className="stack">{(v.options as string[]).map((s) => <button key={s} className="btn small" onClick={() => mv({ type: "guess", option: s })}>{t(s)}</button>)}</div>
        </>
      )}
      {v.last && (
        <p className="muted small">
          Last round: {v.last.clue} → guessed “{t(v.last.guess)}”{v.last.guess === v.last.scene ? ", right!" : `, it was “${t(v.last.scene)}”.`}
        </p>
      )}
    </>
  )
}

/* ── G11 Two choices ───────────────────────────────────────────── */

const G11 = ({ v, me, mv, done }: P) => {
  const hist = v.history as [string, string][]
  return (
    <>
      <Pips total={6} results={hist.map((h) => h[0] === h[1])} />
      {!done && v.q && (
        <>
          <p><b>{t(v.q)}</b></p>
          <div className="row">
            {["a", "b"].map((x) => {
              const id = `${v.q}${x}`
              return <button key={id} className={`btn ${v.mine === id ? "primary" : ""}`} disabled={Boolean(v.mine)} onClick={() => mv({ choice: id })}>{t(id)}</button>
            })}
          </div>
          <Locks mine={Boolean(v.mine)} theirs={v.theirsLocked} done={done} />
        </>
      )}
      {hist.length > 0 && (
        <ol className="log small">
          {hist.map((h, i) => <li key={i}>{t(h[me])} · partner {t(h[other(me)])}{h[0] === h[1] ? " · same" : ""}</li>)}
        </ol>
      )}
      {hist.length >= 6 && <p className="small">You agreed on {hist.filter((h) => h[0] === h[1]).length} of {hist.length}.</p>}
    </>
  )
}

/* ── G12 Opinion scale ─────────────────────────────────────────── */

const G12 = ({ v, me, mv, done }: P) => {
  const hist = v.history as { a: number; b: number; gap: number }[]
  const mineOf = (h: { a: number; b: number }) => (me === 0 ? h.a : h.b)
  const theirsOf = (h: { a: number; b: number }) => (me === 0 ? h.b : h.a)
  return (
    <>
      <Pips total={6} results={hist.map((h) => (h.gap === 0 ? true : h.gap >= 3 ? false : null))} />
      {!done && v.statement && (
        <>
          <p><b>“{t(v.statement)}”</b></p>
          <div className="row scale">
            <span className="muted small">Disagree</span>
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`btn small ${v.mine === n ? "primary" : ""}`} disabled={v.mine !== null} onClick={() => mv({ rating: n })}>{n}</button>)}
            <span className="muted small">Agree</span>
          </div>
          <Locks mine={v.mine !== null} theirs={v.theirsLocked} done={done} />
        </>
      )}
      {hist.length > 0 && (
        <ol className="log small">
          {hist.map((h, i) => <li key={i}>You {mineOf(h)} · partner {theirsOf(h)} · gap {h.gap}</li>)}
        </ol>
      )}
    </>
  )
}

/* ── G13 Same word ─────────────────────────────────────────────── */

const G13 = ({ v, me, mv, done }: P) => {
  const trail = v.trail as [string, string][]
  return (
    <>
      <p className="small">Try {Math.min(v.attempts + 1, 8)} of 8. Type one word at the same time and aim for the same one.</p>
      {!done && (
        <>
          {v.mine ? <p className="small">You wrote <b>{v.mine}</b>.</p> : <TextMove placeholder="One word" max={30} label="Lock word" onSend={(s) => mv({ word: s })} />}
          <Locks mine={Boolean(v.mine)} theirs={v.theirsLocked} done={done} />
        </>
      )}
      {trail.length > 0 && <ol className="log small">{trail.map((w, i) => <li key={i}>{w[me]} · {w[other(me)]}{w[0] === w[1] ? " · match!" : ""}</li>)}</ol>}
    </>
  )
}

/* ── G14 Find the lie ──────────────────────────────────────────── */

function WriteStatements({ mv }: { mv: Move }) {
  const [s, setS] = useState(["", "", ""])
  const [lie, setLie] = useState<number | null>(null)
  const ok = s.every((x) => x.trim().length >= 3) && lie !== null
  return (
    <form className="write3" onSubmit={async (e) => { e.preventDefault(); if (ok && (await mv({ type: "write", statements: s.map((x) => x.trim()), lie })).ok) setS(["", "", ""]) }}>
      <p className="small">Write three things about yourself. Mark the one that's false.</p>
      {s.map((x, i) => (
        <div key={i} className="row tight">
          <input type="text" value={x} maxLength={80} placeholder={`Statement ${i + 1}`} aria-label={`Statement ${i + 1}`} onChange={(e) => setS(s.map((y, j) => (j === i ? e.target.value : y)))} />
          <label className="check small"><input type="radio" name="lie" checked={lie === i} onChange={() => setLie(i)} /> Lie</label>
        </div>
      ))}
      <button className="btn small primary" disabled={!ok}>Send</button>
    </form>
  )
}
const G14 = ({ v, me, mv, done }: P) => {
  const writer = v.writer === me
  const log = v.log as { writer: Seat; statements: string[]; lie: number; guess: number }[]
  return (
    <>
      <Pips total={4} results={log.map((l) => (l.writer === me ? l.guess !== l.lie : l.guess === l.lie))} />
      <Score a={v.score[me]} b={v.score[other(me)]} label=" pts" />
      {!done && writer && !v.statements && <><p className="turn mine">You write this round</p><WriteStatements mv={mv} /></>}
      {!done && writer && v.statements && <p className="turn">Your partner is finding the lie…</p>}
      {!done && !writer && !v.statements && <p className="turn">Your partner is writing three statements…</p>}
      {!done && !writer && v.statements && (
        <>
          <p className="turn mine">Which one is the lie?</p>
          <div className="stack">{(v.statements as string[]).map((s, i) => <button key={i} className="btn small" onClick={() => mv({ type: "guess", index: i })}>{s}</button>)}</div>
        </>
      )}
      {log.length > 0 && (
        <ol className="log small">
          {log.map((l, i) => <li key={i}>{l.writer === me ? "Your" : "Their"} lie: “{l.statements[l.lie]}” · {l.guess === l.lie ? "found" : "missed"}</li>)}
        </ol>
      )}
    </>
  )
}

/* ── G15 Twenty questions ──────────────────────────────────────── */

const ANSWERS: [string, string][] = [["yes", "Yes"], ["no", "No"], ["sometimes", "Sometimes"]]
const G15 = ({ v, me, mv, done }: P) => {
  const chooser = v.chooser === me
  const answers = v.answers as string[]
  const log = v.log as { secret: string; guessed: boolean }[]
  return (
    <>
      <p className="small">Round {Math.min(v.round + 1, 2)} of 2 · rounds won: you {v.roundWins[me]}, partner {v.roundWins[other(me)]}</p>
      {!done && chooser && !v.chosen && (
        <>
          <p className="turn mine">Pick a secret</p>
          <div className="stack">{(v.offered as string[]).map((s) => <button key={s} className="btn small" onClick={() => mv({ type: "choose", secret: s })}>{t(s)}</button>)}</div>
        </>
      )}
      {!done && chooser && v.chosen && (
        <>
          <p className="small">Your secret: <b>{t(v.secret)}</b>. Answer each question your partner asks in the chat.</p>
          <div className="row">{ANSWERS.map(([k, name]) => <button key={k} className="btn small" disabled={answers.length >= 20} onClick={() => mv({ type: "answer", answer: k })}>{name}</button>)}</div>
        </>
      )}
      {!done && !chooser && !v.chosen && <p className="turn">Your partner is picking a secret…</p>}
      {!done && !chooser && v.chosen && (
        <>
          <p className="small">Ask yes-or-no questions in the chat, then guess here.</p>
          <div className="chips">{ITEMS.map((it) => <button key={it.id} className="chip" disabled={(v.wrong as string[]).includes(it.id)} onClick={() => mv({ type: "guess", secret: it.id })}>{it.en}</button>)}</div>
        </>
      )}
      {!done && v.chosen && <p className="small">Answers {answers.length} of 20: {answers.length ? answers.map((a) => ANSWERS.find((x) => x[0] === a)?.[1]).join(", ") : "none yet"}</p>}
      {log.length > 0 && <ol className="log small">{log.map((l, i) => <li key={i}>Round {i + 1}: {t(l.secret)} · {l.guessed ? "guessed" : "not guessed"}</li>)}</ol>}
    </>
  )
}

/* ── G16 One Suitcase ──────────────────────────────────────────── */

function PickThree({ objects, label, onSend, locked }: { objects: string[]; label: string; onSend: (ids: string[]) => void; locked: string[] | null }) {
  const [sel, setSel] = useState<string[]>([])
  const shown = locked ?? sel
  return (
    <>
      <div className="items">
        {objects.map((id) => {
          const on = shown.includes(id)
          return (
            <button key={id} className={`btn small item ${on ? "primary" : ""}`} aria-pressed={on} disabled={Boolean(locked) || (!on && sel.length >= 3)} onClick={() => setSel(on ? sel.filter((x) => x !== id) : [...sel, id])}>
              <span aria-hidden="true">{icon(id)}</span> {t(id)}
            </button>
          )
        })}
      </div>
      {!locked && <button className="btn small primary" disabled={sel.length !== 3} onClick={() => onSend(sel)}>{label} ({sel.length}/3)</button>}
    </>
  )
}
const G16 = ({ v, me, mv, done }: P) => {
  const list = (ids: string[] | null) => (ids ?? []).map((id) => `${icon(id)} ${t(id)}`).join(", ")
  const hist = v.history as [string[], string[]][]
  return (
    <>
      {!v.dest ? (
        <>
          <p className="small">Pack three items privately. The destination is revealed once you've both packed.</p>
          <PickThree objects={v.objects} label="Pack" locked={v.mySel} onSend={(items) => mv({ type: "select", items })} />
          <Locks mine={Boolean(v.mySel)} theirs={v.theirSelLocked} done={done} />
        </>
      ) : (
        <>
          <p><b>{icon(v.dest)} {t(v.dest)}</b></p>
          <p className="small">You packed: {list(v.sel[me])}<br />Partner packed: {list(v.sel[other(me)])}</p>
          {!done && (
            <>
              <p className="small">Agree on one suitcase. Try {v.attempts + 1} of 3. Talk it over in the chat.</p>
              <PickThree key={v.attempts} objects={v.objects} label="Propose" locked={v.myProp} onSend={(items) => mv({ type: "propose", items })} />
              <Locks mine={Boolean(v.myProp)} theirs={v.theirPropLocked} done={done} />
            </>
          )}
          {hist.length > 0 && <ol className="log small">{hist.map((h, i) => <li key={i}>You: {list(h[me])} · partner: {list(h[other(me)])}</li>)}</ol>}
        </>
      )}
    </>
  )
}

/* ── G17 Six Lines ─────────────────────────────────────────────── */

const G17 = ({ v, me, mv, done }: P) => (
  <>
    <p className="small"><b>{t(v.setting)}</b></p>
    <ol className="story">
      {(v.lines as { seat: Seat; text: string }[]).map((l, i) => (
        <li key={i} className={who(l.seat, me)}>
          {l.text}
          {i === 2 && v.twist && <span className="twist">{t(v.twist)}</span>}
        </li>
      ))}
    </ol>
    {!done && <p className="muted small">Line {v.lines.length + 1} of 6</p>}
    <Turn v={v} me={me} done={done} />
    {!done && v.turn === me && <TextMove placeholder="Write the next line" max={120} label="Add line" onSend={(s) => mv({ text: s })} />}
  </>
)

/* ── G18 Split Clue ────────────────────────────────────────────── */

const clueText = (id: string) => CITY_CLUES.find((c) => c.id === id)?.en ?? id
const G18 = ({ v, me, mv, done }: P) => {
  const hist = v.history as { picks: [string, string]; ok: boolean }[]
  return (
    <>
      <Pips total={3} results={hist.map((h) => h.ok)} />
      {!done && v.puzzle && (
        <>
          <p className="small">Your clue: <b>{clueText(v.puzzle.clue)}</b></p>
          <p className="muted small">Your partner has a different clue. Talk it through in the chat, then both pick the one place that fits both.</p>
          <div className="row">{(v.puzzle.destinations as string[]).map((c) => <button key={c} className={`btn small ${v.mine === c ? "primary" : ""}`} disabled={Boolean(v.mine)} onClick={() => mv({ pick: c })}>{t(c)}</button>)}</div>
          <Locks mine={Boolean(v.mine)} theirs={v.theirsLocked} done={done} />
        </>
      )}
      {hist.length > 0 && <ol className="log small">{hist.map((h, i) => <li key={i}>You {t(h.picks[me])} · partner {t(h.picks[other(me)])} · {h.ok ? "solved" : "missed"}</li>)}</ol>}
    </>
  )
}

const BODIES: Record<string, (p: P) => ReactNode> = { G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G13, G14, G15, G16, G17, G18 }
