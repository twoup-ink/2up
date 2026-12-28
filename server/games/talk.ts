import { CITIES, CITY_CLUES, CITY_FACTS, DESTINATIONS, ITEMS, PACK_ITEMS, SCENES, STORIES } from "../content.ts"
import { pick, shuffle } from "../util.ts"
import { byHigher, E, type GameDef, int, obj, other, type Rng, sealed, type Seat } from "./types.ts"

/* G10 Emoji clues: six rounds, giver swaps each round ------------------
 * Giver view   { round, giver, results, offered, sceneChosen, scene, clue, last }
 * Guesser view { round, giver, results, sceneChosen, clue, options, last }
 * Moves { type:"scene", scene }, { type:"clue", text }, { type:"guess", option }.
 * (inferred) The giver is offered 3 scenes; the guesser's 4 options are the scene plus 3 random others.
 * (inferred) Outcome coop "done", score = rounds guessed right.
 * (inferred) Once finished, giver is null so neither seat is shown a picker. */
const G10_ROUNDS = 6
interface G10S {
  round: number
  giver: Seat
  offered: string[]
  scene: string | null
  clue: string | null
  options: string[]
  results: boolean[]
  last: { clue: string; guess: string; scene: string } | null
}
const sceneIds = SCENES.map((x) => x.id as string)
export const G10: GameDef<G10S> = {
  id: "G10",
  group: "conversation",
  language: true,
  init: (r, first) => ({ round: 0, giver: first, offered: shuffle(r, sceneIds).slice(0, 3), scene: null, clue: null, options: [], results: [], last: null }),
  move(s, seat, m, r) {
    if (s.round >= G10_ROUNDS) return E.OVER
    const o = obj(m)
    if (o.type === "scene") {
      if (seat !== s.giver) return E.TURN
      if (s.scene !== null) return E.LOCKED
      if (typeof o.scene !== "string" || !s.offered.includes(o.scene)) return E.BAD
      s.scene = o.scene
      s.options = shuffle(r, [o.scene, ...shuffle(r, sceneIds.filter((x) => x !== o.scene)).slice(0, 3)])
      return null
    }
    if (o.type === "clue") {
      if (seat !== s.giver) return E.TURN
      if (s.scene === null) return E.BAD
      if (s.clue !== null) return E.LOCKED
      // 1 to 5 emoji, locked: the giver's browser checks they are emoji before locking them
      const c = sealed(o.text, 1, 160)
      if (!c) return E.BAD
      s.clue = c
      return null
    }
    if (o.type === "guess") {
      if (seat === s.giver || s.clue === null) return E.TURN
      if (typeof o.option !== "string" || !s.options.includes(o.option)) return E.BAD
      const scene = s.scene!
      s.results.push(o.option === scene)
      s.last = { clue: s.clue, guess: o.option, scene }
      s.round++
      s.giver = other(s.giver)
      s.offered = s.round < G10_ROUNDS ? shuffle(r, sceneIds).slice(0, 3) : []
      s.scene = null
      s.clue = null
      s.options = []
      return null
    }
    return E.BAD
  },
  view(s, seat) {
    const done = s.round >= G10_ROUNDS
    const base = { round: s.round, giver: done ? null : s.giver, results: s.results, sceneChosen: s.scene !== null, clue: s.clue, last: s.last }
    if (!done && seat === s.giver) return { ...base, offered: s.offered, scene: s.scene }
    return { ...base, options: s.clue !== null ? s.options : [] }
  },
  turn: (s) => (s.round >= G10_ROUNDS ? null : s.clue !== null ? other(s.giver) : s.giver),
  outcome: (s) => (s.round < G10_ROUNDS ? { done: false } : { done: true, coop: "done", score: s.results.filter(Boolean).length }),
  round: (s) => s.round,
}

/* G14 Find the lie: four rounds, writer alternates ---------------------
 * View { writer, round, score, statements, log: {writer, statements, lie, guess}[] }.
 * Moves { type:"write", statements:[3], lie } and { type:"guess", index }.
 * (inferred) The writer alternates starting with the first seat; a right guess scores for the
 * guesser, a wrong one for the writer. Statements are 3..80 characters. */
const G14_ROUNDS = 4
interface G14S {
  writer: Seat
  round: number
  score: [number, number]
  statements: string[] | null
  lie: number | null
  log: { writer: Seat; statements: string[]; lie: number; guess: number }[]
}
export const G14: GameDef<G14S> = {
  id: "G14",
  group: "conversation",
  language: true,
  init: (_r, first) => ({ writer: first, round: 0, score: [0, 0], statements: null, lie: null, log: [] }),
  move(s, seat, m) {
    if (s.round >= G14_ROUNDS) return E.OVER
    const o = obj(m)
    if (o.type === "write") {
      if (seat !== s.writer) return E.TURN
      if (s.statements) return E.LOCKED
      if (!Array.isArray(o.statements) || o.statements.length !== 3) return E.BAD
      const lie = int(o.lie, 0, 2)
      if (lie === null) return E.BAD
      const out: string[] = []
      for (const x of o.statements) {
        const t = sealed(x, 3, 640)
        if (!t) return E.BAD
        out.push(t)
      }
      s.statements = out
      s.lie = lie
      return null
    }
    if (o.type === "guess") {
      if (seat === s.writer || !s.statements) return E.TURN
      const g = int(o.index, 0, 2)
      if (g === null) return E.BAD
      s.score[g === s.lie ? seat : s.writer]++
      s.log.push({ writer: s.writer, statements: s.statements, lie: s.lie!, guess: g })
      s.round++
      s.writer = other(s.writer)
      s.statements = null
      s.lie = null
      return null
    }
    return E.BAD
  },
  view: (s) => ({ writer: s.writer, round: s.round, score: s.score, statements: s.statements, log: s.log }),
  turn: (s) => (s.round >= G14_ROUNDS ? null : s.statements ? other(s.writer) : s.writer),
  outcome: (s) => (s.round < G14_ROUNDS ? { done: false } : { done: true, winner: byHigher(s.score[0], s.score[1]) }),
  round: (s) => s.round,
}

/* G15 Twenty questions: two rounds, chooser swaps ----------------------
 * Chooser view { chooser, round, roundWins, offered, chosen, secret, answers, wrong, log }
 * Guesser view { chooser, round, roundWins, chosen, answers, wrong, log }
 * Moves { type:"choose", secret }, { type:"answer", answer }, { type:"guess", secret }.
 * (inferred) The chooser is offered 4 secrets. A round ends on a right guess (guesser wins it) or on a
 * wrong guess once 20 answers exist (chooser wins it). Repeating a wrong guess is REPEAT_GUESS.
 * (inferred) Once finished, chooser is null so neither seat is shown a picker. */
const G15_ROUNDS = 2
type Answer = "yes" | "no" | "sometimes"
interface G15S {
  chooser: Seat
  round: number
  roundWins: [number, number]
  offered: string[]
  secret: string | null
  answers: Answer[]
  wrong: string[]
  log: { secret: string; guessed: boolean }[]
}
const secretIds = ITEMS.map((x) => x.id as string)
export const G15: GameDef<G15S> = {
  id: "G15",
  group: "conversation",
  language: true,
  init: (r, first) => ({ chooser: first, round: 0, roundWins: [0, 0], offered: shuffle(r, secretIds).slice(0, 4), secret: null, answers: [], wrong: [], log: [] }),
  move(s, seat, m, r) {
    if (s.round >= G15_ROUNDS) return E.OVER
    const o = obj(m)
    const endRound = (guessed: boolean) => {
      s.roundWins[guessed ? other(s.chooser) : s.chooser]++
      s.log.push({ secret: s.secret!, guessed })
      s.round++
      s.chooser = other(s.chooser)
      s.offered = s.round < G15_ROUNDS ? shuffle(r, secretIds).slice(0, 4) : []
      s.secret = null
      s.answers = []
      s.wrong = []
    }
    if (o.type === "choose") {
      if (seat !== s.chooser) return E.TURN
      if (s.secret !== null) return E.LOCKED
      if (typeof o.secret !== "string" || !s.offered.includes(o.secret)) return E.BAD
      s.secret = o.secret
      return null
    }
    if (o.type === "answer") {
      if (seat !== s.chooser) return E.TURN
      if (s.secret === null) return E.BAD
      if (o.answer !== "yes" && o.answer !== "no" && o.answer !== "sometimes") return E.BAD
      if (s.answers.length >= 20) return E.BAD
      s.answers.push(o.answer)
      return null
    }
    if (o.type === "guess") {
      if (seat === s.chooser) return E.TURN
      if (s.secret === null) return E.READY
      if (typeof o.secret !== "string" || !secretIds.includes(o.secret)) return E.BAD
      if (s.wrong.includes(o.secret)) return "REPEAT_GUESS"
      if (o.secret === s.secret) endRound(true)
      else if (s.answers.length >= 20) endRound(false)
      else s.wrong.push(o.secret)
      return null
    }
    return E.BAD
  },
  view(s, seat) {
    const done = s.round >= G15_ROUNDS
    const base = { chooser: done ? null : s.chooser, round: s.round, roundWins: s.roundWins, chosen: s.secret !== null, answers: s.answers, wrong: s.wrong, log: s.log }
    return !done && seat === s.chooser ? { ...base, offered: s.offered, secret: s.secret } : base
  },
  turn: (s) => (s.round >= G15_ROUNDS ? null : s.secret === null ? s.chooser : "both"),
  outcome: (s) => (s.round < G15_ROUNDS ? { done: false } : { done: true, winner: byHigher(s.roundWins[0], s.roundWins[1]) }),
  round: (s) => s.round,
}

/* G16 One Suitcase ------------------------------------------------------
 * View { objects, mySel, theirSelLocked, dest, sel, myProp, theirPropLocked, attempts, won, history }.
 * Moves { type:"select", items:[3] } and { type:"propose", items:[3] }. Every 3-item array is
 * stored sorted by id, so the client's `join()` comparison matches the server's.
 * (inferred) `sel` is null until both have packed (revealed together with `dest`).
 * (inferred) No score: outcome is coop "win" or "lose". */
const G16_ATTEMPTS = 3
const itemIds = PACK_ITEMS.map((x) => x.id as string)
interface G16S {
  dest: string
  sel: [string[] | null, string[] | null]
  prop: [string[] | null, string[] | null]
  history: [string[], string[]][]
  won: boolean
}
export function threeItems(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length !== 3) return null
  if (new Set(v).size !== 3 || !v.every((x) => typeof x === "string" && itemIds.includes(x))) return null
  return [...(v as string[])].sort((a, b) => itemIds.indexOf(a) - itemIds.indexOf(b))
}
const g16over = (s: G16S) => s.won || s.history.length >= G16_ATTEMPTS
export const G16: GameDef<G16S> = {
  id: "G16",
  group: "original",
  init: (r) => ({ dest: pick(r, DESTINATIONS).id, sel: [null, null], prop: [null, null], history: [], won: false }),
  move(s, seat, m) {
    if (g16over(s)) return E.OVER
    const o = obj(m)
    if (o.type !== "select" && o.type !== "propose") return E.BAD
    const items = threeItems(o.items)
    if (!items) return E.BAD
    if (o.type === "select") {
      if (s.sel[seat]) return E.LOCKED
      s.sel[seat] = items
      return null
    }
    if (!s.sel[0] || !s.sel[1]) return E.READY
    if (s.prop[seat]) return E.LOCKED
    s.prop[seat] = items
    const [a, b] = s.prop
    if (a && b) {
      s.history.push([a, b])
      s.prop = [null, null]
      if (a.join() === b.join()) s.won = true
    }
    return null
  },
  view(s, seat) {
    const both = Boolean(s.sel[0] && s.sel[1])
    return {
      objects: itemIds,
      mySel: s.sel[seat],
      theirSelLocked: s.sel[other(seat)] !== null,
      dest: both ? s.dest : null,
      sel: both ? s.sel : null,
      myProp: s.prop[seat],
      theirPropLocked: s.prop[other(seat)] !== null,
      attempts: s.history.length,
      won: s.won,
      history: s.history,
    }
  },
  turn: (s) => (g16over(s) ? null : "both"),
  outcome: (s) => (s.won ? { done: true, coop: "win" } : s.history.length >= G16_ATTEMPTS ? { done: true, coop: "lose" } : { done: false }),
  round: (s) => s.history.length,
}

/* G17 Six Lines --------------------------------------------------------
 * View { setting, twist, lines: {seat, text}[], turn }. Move { text } (1..120 chars).
 * The twist (one of the setting's twists) is shown once 3 lines exist. Outcome coop "done". */
const G17_LINES = 6
interface G17S { setting: string; twist: string; lines: { seat: Seat; text: string }[]; turn: Seat }
export const G17: GameDef<G17S> = {
  id: "G17",
  group: "original",
  language: true,
  init(r, first) {
    const st = pick(r, STORIES)
    return { setting: st.id, twist: pick(r, st.twists), lines: [], turn: first }
  },
  move(s, seat, m) {
    if (s.lines.length >= G17_LINES) return E.OVER
    if (seat !== s.turn) return E.TURN
    const t = sealed(obj(m).text, 1, 960)
    if (!t) return E.BAD
    s.lines.push({ seat, text: t })
    s.turn = other(seat)
    return null
  },
  view: (s) => ({ setting: s.setting, twist: s.lines.length >= 3 ? s.twist : null, lines: s.lines, turn: s.turn }),
  turn: (s) => (s.lines.length >= G17_LINES ? null : s.turn),
  outcome: (s) => (s.lines.length >= G17_LINES ? { done: true, coop: "done" } : { done: false }),
}

/* G18 Split Clue: three puzzles ----------------------------------------
 * View { puzzle: {clue, destinations} | null, i, mine, theirsLocked, history: {picks, ok}[] }.
 * Each seat sees only its own clue. Move { pick: cityId }.
 * (inferred) 4 destinations per puzzle: the one city that fits both clues, one that fits only the
 * viewer-0 clue, one that fits only the viewer-1 clue, and one more that fails at least one clue.
 * No destination is arguable (CITY_FACTS.maybe) for either clue, and no clue pair repeats.
 * (inferred) ok = both picked the answer. Outcome coop "done", score = puzzles solved. */
const G18_PUZZLES = 3
const DEST_COUNT = 4
const clueIds = CITY_CLUES.map((c) => c.id as string)
const cityIds = CITIES.map((c) => c.id as string)
export const fits = (city: string, clue: string) => CITY_FACTS[city].yes.includes(clue)
export const arguable = (city: string, clue: string) => CITY_FACTS[city].maybe.includes(clue)
export interface SplitPuzzle { clues: [string, string]; destinations: string[]; answer: string }
export function buildSplitClue(r: Rng, avoid: Set<string> = new Set()): SplitPuzzle {
  for (let tries = 0; tries < 1000; tries++) {
    const [a, b] = shuffle(r, clueIds).slice(0, 2)
    if (avoid.has([a, b].sort().join())) continue
    const clean = cityIds.filter((c) => !arguable(c, a) && !arguable(c, b))
    const both = clean.filter((c) => fits(c, a) && fits(c, b))
    const onlyA = clean.filter((c) => fits(c, a) && !fits(c, b))
    const onlyB = clean.filter((c) => fits(c, b) && !fits(c, a))
    if (!both.length || !onlyA.length || !onlyB.length) continue
    const answer = pick(r, both)
    const da = pick(r, onlyA), db = pick(r, onlyB)
    const rest = clean.filter((c) => !(fits(c, a) && fits(c, b)) && c !== da && c !== db)
    if (rest.length < DEST_COUNT - 3) continue
    const destinations = shuffle(r, [answer, da, db, ...shuffle(r, rest).slice(0, DEST_COUNT - 3)])
    return { clues: [a, b], destinations, answer }
  }
  return { clues: ["olympics", "asia"], destinations: ["sydney", "tokyo", "dubai", "madrid"], answer: "tokyo" }
}
interface G18S { puzzles: SplitPuzzle[]; locked: [string | null, string | null]; history: { picks: [string, string]; ok: boolean }[] }
export const G18: GameDef<G18S> = {
  id: "G18",
  group: "original",
  language: true,
  init(r) {
    const used = new Set<string>()
    const puzzles: SplitPuzzle[] = []
    for (let k = 0; k < G18_PUZZLES; k++) {
      const p = buildSplitClue(r, used)
      used.add([...p.clues].sort().join())
      puzzles.push(p)
    }
    return { puzzles, locked: [null, null], history: [] }
  },
  move(s, seat, m) {
    const i = s.history.length
    if (i >= G18_PUZZLES) return E.OVER
    const c = obj(m).pick
    if (typeof c !== "string" || !s.puzzles[i].destinations.includes(c)) return E.BAD
    if (s.locked[seat] !== null) return E.LOCKED
    s.locked[seat] = c
    const [a, b] = s.locked
    if (a !== null && b !== null) {
      const ans = s.puzzles[i].answer
      s.history.push({ picks: [a, b], ok: a === ans && b === ans })
      s.locked = [null, null]
    }
    return null
  },
  view(s, seat) {
    const i = s.history.length
    const p = s.puzzles[i]
    return {
      puzzle: p ? { clue: p.clues[seat], destinations: p.destinations } : null,
      i,
      mine: s.locked[seat],
      theirsLocked: s.locked[other(seat)] !== null,
      history: s.history,
    }
  },
  turn: (s) => (s.history.length >= G18_PUZZLES ? null : "both"),
  outcome: (s) => (s.history.length < G18_PUZZLES ? { done: false } : { done: true, coop: "done", score: s.history.filter((h) => h.ok).length }),
  round: (s) => s.history.length,
}
