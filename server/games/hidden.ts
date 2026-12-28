import { EITHER_OR, STATEMENTS } from "../content.ts"
import { shuffle } from "../util.ts"
import { E, type GameDef, int, obj, other, sealed, type Seat } from "./types.ts"

/* G07 Hand signs: lock, reveal, first to two, ties replay --------------
 * View { score, mine, theirsLocked, history: [sign0, sign1][] }. Move { sign }. */
type Sign = "rock" | "paper" | "scissors"
const BEATS: Record<Sign, Sign> = { rock: "scissors", paper: "rock", scissors: "paper" }
interface G07S { locked: [Sign | null, Sign | null]; history: [Sign, Sign][]; score: [number, number] }
export const G07: GameDef<G07S> = {
  id: "G07",
  group: "hidden",
  init: () => ({ locked: [null, null], history: [], score: [0, 0] }),
  move(s, seat, m) {
    if (this.outcome(s).done) return E.OVER
    const sign = obj(m).sign
    if (sign !== "rock" && sign !== "paper" && sign !== "scissors") return E.BAD
    if (s.locked[seat]) return E.LOCKED
    s.locked[seat] = sign
    const [a, b] = s.locked
    if (a && b) {
      if (a !== b) s.score[BEATS[a] === b ? 0 : 1]++
      s.history.push([a, b])
      s.locked = [null, null]
    }
    return null
  },
  view: (s, seat) => ({ score: s.score, mine: s.locked[seat], theirsLocked: s.locked[other(seat)] !== null, history: s.history }),
  turn: (s) => (G07.outcome(s).done ? null : "both"),
  outcome: (s) => (s.score[0] >= 2 ? { done: true, winner: 0 } : s.score[1] >= 2 ? { done: true, winner: 1 } : { done: false }),
  round: (s) => s.history.length,
}

/* G09 Number race ------------------------------------------------------
 * View { mySecret, ready, turn, solved, over, guesses, reveal }.
 * Moves { type:"lock", n: 1..100 } and { type:"guess", n }.
 * solved[seat] is that seat's guess count once it found the number, else null.
 * (inferred) Once one seat has solved, the turn stays with the seat that has not. */
type Hint = "higher" | "lower" | "correct"
interface G09S { secret: [number | null, number | null]; guesses: [{ n: number; hint: Hint }[], { n: number; hint: Hint }[]]; turn: Seat }
const g09solved = (s: G09S, seat: Seat): number | null => (s.guesses[seat].some((g) => g.hint === "correct") ? s.guesses[seat].length : null)
const g09over = (s: G09S) => g09solved(s, 0) !== null && g09solved(s, 1) !== null
export const G09: GameDef<G09S> = {
  id: "G09",
  group: "hidden",
  init: (_r, first) => ({ secret: [null, null], guesses: [[], []], turn: first }),
  move(s, seat, m) {
    if (g09over(s)) return E.OVER
    const o = obj(m)
    if (o.type === "lock") {
      if (s.secret[seat] !== null) return E.LOCKED
      const n = int(o.n, 1, 100)
      if (n === null) return E.BAD
      s.secret[seat] = n
      return null
    }
    if (o.type !== "guess") return E.BAD
    if (s.secret[0] === null || s.secret[1] === null) return E.READY
    if (s.turn !== seat || g09solved(s, seat) !== null) return E.TURN
    const n = int(o.n, 1, 100)
    if (n === null) return E.BAD
    const target = s.secret[other(seat)]!
    s.guesses[seat].push({ n, hint: n === target ? "correct" : n < target ? "higher" : "lower" })
    if (g09solved(s, other(seat)) === null) s.turn = other(seat)
    else if (g09solved(s, seat) !== null) s.turn = seat
    return null
  },
  view: (s, seat) => ({
    mySecret: s.secret[seat],
    ready: [s.secret[0] !== null, s.secret[1] !== null],
    turn: s.turn,
    solved: [g09solved(s, 0), g09solved(s, 1)],
    over: g09over(s),
    guesses: s.guesses,
    reveal: g09over(s) ? [s.secret[0], s.secret[1]] : null,
  }),
  turn: (s) => (s.secret[0] === null || s.secret[1] === null ? "both" : g09over(s) ? null : s.turn),
  outcome(s) {
    if (!g09over(s)) return { done: false }
    const a = s.guesses[0].length, b = s.guesses[1].length
    return { done: true, winner: a === b ? null : a < b ? 0 : 1 }
  },
}

/* G11 Two choices: six either-or questions -----------------------------
 * View { q, i, mine, theirsLocked, history: [choice0, choice1][] }. Move { choice: "qNa"|"qNb" }.
 * (inferred) Outcome coop "done", score = number of agreements. i is 6 once finished. */
const QN = 6
interface G11S { qs: string[]; locked: [string | null, string | null]; history: [string, string][] }
export const G11: GameDef<G11S> = {
  id: "G11",
  group: "conversation",
  init: (r) => ({ qs: shuffle(r, EITHER_OR).slice(0, QN).map((q) => q.id), locked: [null, null], history: [] }),
  move(s, seat, m) {
    if (s.history.length >= QN) return E.OVER
    const q = s.qs[s.history.length]
    const choice = obj(m).choice
    if (choice !== `${q}a` && choice !== `${q}b`) return E.BAD
    if (s.locked[seat] !== null) return E.LOCKED
    s.locked[seat] = choice
    const [a, b] = s.locked
    if (a !== null && b !== null) {
      s.history.push([a, b])
      s.locked = [null, null]
    }
    return null
  },
  view: (s, seat) => ({
    q: s.history.length < QN ? s.qs[s.history.length] : null,
    i: s.history.length,
    mine: s.locked[seat],
    theirsLocked: s.locked[other(seat)] !== null,
    history: s.history,
  }),
  turn: (s) => (s.history.length >= QN ? null : "both"),
  outcome: (s) => (s.history.length < QN ? { done: false } : { done: true, coop: "done", score: s.history.filter(([a, b]) => a === b).length }),
  round: (s) => s.history.length,
}

/* G12 Opinion scale: rate six statements 1-5 ---------------------------
 * View { statement, i, mine, theirsLocked, history: {a, b, gap}[] }. Move { rating: 1..5 }.
 * (inferred) Outcome coop "done", score = number of exact matches (gap 0). */
interface G12S { st: string[]; locked: [number | null, number | null]; history: { a: number; b: number; gap: number }[] }
export const G12: GameDef<G12S> = {
  id: "G12",
  group: "conversation",
  init: (r) => ({ st: shuffle(r, STATEMENTS).slice(0, QN).map((x) => x.id), locked: [null, null], history: [] }),
  move(s, seat, m) {
    if (s.history.length >= QN) return E.OVER
    const v = int(obj(m).rating, 1, 5)
    if (v === null) return E.BAD
    if (s.locked[seat] !== null) return E.LOCKED
    s.locked[seat] = v
    const [a, b] = s.locked
    if (a !== null && b !== null) {
      s.history.push({ a, b, gap: Math.abs(a - b) })
      s.locked = [null, null]
    }
    return null
  },
  view: (s, seat) => ({
    statement: s.history.length < QN ? s.st[s.history.length] : null,
    i: s.history.length,
    mine: s.locked[seat],
    theirsLocked: s.locked[other(seat)] !== null,
    history: s.history,
  }),
  turn: (s) => (s.history.length >= QN ? null : "both"),
  outcome: (s) => (s.history.length < QN ? { done: false } : { done: true, coop: "done", score: s.history.filter((h) => h.gap === 0).length }),
  round: (s) => s.history.length,
}

/* G13 Same word: both type at once, eight attempts ---------------------
 * View { mine, theirsLocked, attempts, won, trail: [word0, word1][] }. Move { word, tag }.
 * Every word is a locked box. The tag is made by the browsers from their shared secret and the word,
 * trimmed and lower-cased, so the same word always gives the same tag inside one chat.
 * A word either player already used in an earlier attempt is REPEAT_WORD.
 * Outcome coop "win" (score = attempts) or "lose". */
const MAX_ATTEMPTS = 8
/** A locked word, plus a tag only the two browsers can make: the same word gives the same tag in this chat. */
interface Word { box: string; tag: string }
interface G13S { locked: [Word | null, Word | null]; trail: [Word, Word][]; won: boolean }
const TAG = /^[A-Za-z0-9+/]{22}==$/
const g13over = (s: G13S) => s.won || s.trail.length >= MAX_ATTEMPTS
export const G13: GameDef<G13S> = {
  id: "G13",
  group: "conversation",
  language: true,
  init: () => ({ locked: [null, null], trail: [], won: false }),
  move(s, seat, m) {
    if (g13over(s)) return E.OVER
    const o = obj(m)
    const box = sealed(o.word, 1, 240)
    if (!box || typeof o.tag !== "string" || !TAG.test(o.tag)) return E.BAD
    if (s.locked[seat] !== null) return E.LOCKED
    // The words stay locked. Matching and repeats are told from the tags, which the server can compare but not read.
    const tag = o.tag
    if (s.trail.some(([a, b]) => a.tag === tag || b.tag === tag)) return "REPEAT_WORD"
    s.locked[seat] = { box, tag }
    const [a, b] = s.locked
    if (a !== null && b !== null) {
      s.trail.push([a, b])
      s.locked = [null, null]
      if (a.tag === b.tag) s.won = true
    }
    return null
  },
  view: (s, seat) => ({ mine: s.locked[seat]?.box ?? null, theirsLocked: s.locked[other(seat)] !== null, attempts: s.trail.length, won: s.won, trail: s.trail.map(([a, b]) => [a.box, b.box]) }),
  turn: (s) => (g13over(s) ? null : "both"),
  outcome: (s) => (s.won ? { done: true, coop: "win", score: s.trail.length } : s.trail.length >= MAX_ATTEMPTS ? { done: true, coop: "lose" } : { done: false }),
  round: (s) => s.trail.length,
}
