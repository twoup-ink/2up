import { shuffle } from "../util.ts"
import { byHigher, E, type GameDef, int, obj, other, type Outcome, type Seat } from "./types.ts"

/* G01 Three in a row ----------------------------------------------------
 * View { b, turn, winner, draw, line }. Seat 0 plays ✕, seat 1 plays ◯. Move { cell }. */
const LINES3 = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
interface G01S { b: (Seat | null)[]; turn: Seat; line: number[] }
const g01winner = (s: G01S): Seat | null => (s.line.length ? (s.b[s.line[0]] as Seat) : null)
const g01draw = (s: G01S) => !s.line.length && s.b.every((c) => c !== null)
export const G01: GameDef<G01S> = {
  id: "G01",
  group: "board",
  init: (_r, first) => ({ b: Array(9).fill(null), turn: first, line: [] }),
  move(s, seat, m) {
    if (this.outcome(s).done) return E.OVER
    if (s.turn !== seat) return E.TURN
    const c = int(obj(m).cell, 0, 8)
    if (c === null || s.b[c] !== null) return E.BAD
    s.b[c] = seat
    s.line = LINES3.find((l) => l.every((i) => s.b[i] === seat)) ?? []
    if (!this.outcome(s).done) s.turn = other(seat)
    return null
  },
  view: (s) => ({ b: s.b, turn: s.turn, winner: g01winner(s), draw: g01draw(s), line: s.line }),
  turn: (s) => (G01.outcome(s).done ? null : s.turn),
  outcome(s) {
    if (s.line.length) return { done: true, winner: g01winner(s) }
    if (g01draw(s)) return { done: true, winner: null }
    return { done: false }
  },
}

/* G02 Gravity four: 7 columns x 6 rows ---------------------------------
 * View { cols, turn, winner, draw, line: [col,row][] }. Move { col }. */
const C4W = 7, C4H = 6
interface G02S { cols: Seat[][]; turn: Seat; line: [number, number][] }
function c4line(cols: Seat[][], x: number, y: number, seat: Seat): [number, number][] {
  const at = (cx: number, cy: number) => (cx >= 0 && cx < C4W && cy >= 0 && cy < C4H ? cols[cx][cy] : undefined)
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const cells: [number, number][] = [[x, y]]
    for (const dir of [1, -1]) {
      for (let k = 1; at(x + dx * k * dir, y + dy * k * dir) === seat; k++) cells.push([x + dx * k * dir, y + dy * k * dir])
    }
    if (cells.length >= 4) return cells
  }
  return []
}
const g02winner = (s: G02S): Seat | null => (s.line.length ? s.cols[s.line[0][0]][s.line[0][1]] : null)
const g02draw = (s: G02S) => !s.line.length && s.cols.every((c) => c.length >= C4H)
export const G02: GameDef<G02S> = {
  id: "G02",
  group: "board",
  init: (_r, first) => ({ cols: Array.from({ length: C4W }, () => []), turn: first, line: [] }),
  move(s, seat, m) {
    if (this.outcome(s).done) return E.OVER
    if (s.turn !== seat) return E.TURN
    const c = int(obj(m).col, 0, C4W - 1)
    if (c === null) return E.BAD
    if (s.cols[c].length >= C4H) return "FULL_COLUMN"
    s.cols[c].push(seat)
    s.line = c4line(s.cols, c, s.cols[c].length - 1, seat)
    if (!this.outcome(s).done) s.turn = other(seat)
    return null
  },
  view: (s) => ({ cols: s.cols, turn: s.turn, winner: g02winner(s), draw: g02draw(s), line: s.line }),
  turn: (s) => (G02.outcome(s).done ? null : s.turn),
  outcome(s) {
    if (s.line.length) return { done: true, winner: g02winner(s) }
    if (g02draw(s)) return { done: true, winner: null }
    return { done: false }
  },
}

/* G03 Dots and boxes: 4 x 4 dots, 3 x 3 boxes, 24 edges ----------------
 * Horizontal edge (dot-row r 0..3, col c 0..2) = r*3 + c        -> 0..11
 * Vertical edge   (box-row r 0..2, dot-col c 0..3) = 12 + r*4 + c -> 12..23
 * Box (r, c) = r*3 + c; edges top r*3+c, bottom (r+1)*3+c, left 12+r*4+c, right 12+r*4+c+1.
 * View { edges, boxes, turn, score }. Move { edge }. */
const EDGES = 24
export function boxEdges(b: number): number[] {
  const r = Math.floor(b / 3), c = b % 3
  return [r * 3 + c, (r + 1) * 3 + c, 12 + r * 4 + c, 12 + r * 4 + c + 1]
}
interface G03S { edges: (Seat | null)[]; boxes: (Seat | null)[]; turn: Seat }
const g03score = (s: G03S): [number, number] => [s.boxes.filter((x) => x === 0).length, s.boxes.filter((x) => x === 1).length]
export const G03: GameDef<G03S> = {
  id: "G03",
  group: "board",
  init: (_r, first) => ({ edges: Array(EDGES).fill(null), boxes: Array(9).fill(null), turn: first }),
  move(s, seat, m) {
    if (this.outcome(s).done) return E.OVER
    if (s.turn !== seat) return E.TURN
    const e = int(obj(m).edge, 0, EDGES - 1)
    if (e === null || s.edges[e] !== null) return E.BAD
    s.edges[e] = seat
    let closed = 0
    for (let b = 0; b < 9; b++) {
      if (s.boxes[b] === null && boxEdges(b).every((x) => s.edges[x] !== null)) {
        s.boxes[b] = seat
        closed++
      }
    }
    if (!closed) s.turn = other(seat)
    return null
  },
  view: (s) => ({ edges: s.edges, boxes: s.boxes, turn: s.turn, score: g03score(s) }),
  turn: (s) => (G03.outcome(s).done ? null : s.turn),
  outcome(s) {
    if (s.edges.some((x) => x === null)) return { done: false }
    const [a, b] = g03score(s)
    return { done: true, winner: byHigher(a, b) }
  },
}

/* G04 Disc reversal: 6 x 6 ---------------------------------------------
 * View { b, turn, legal: boolean[36] (for the player to move), passed, over }. Move { cell }.
 * (inferred) Standard centre start: the first mover owns cells 15 and 20, the other owns 14 and 21. */
const RV = 6
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
interface G04S { b: (Seat | null)[]; turn: Seat; passed: boolean; over: boolean }
function flips(b: (Seat | null)[], cell: number, seat: Seat): number[] {
  if (b[cell] !== null) return []
  const x0 = cell % RV, y0 = Math.floor(cell / RV)
  const out: number[] = []
  for (const [dx, dy] of DIRS) {
    const run: number[] = []
    let x = x0 + dx, y = y0 + dy
    while (x >= 0 && x < RV && y >= 0 && y < RV && b[y * RV + x] === other(seat)) {
      run.push(y * RV + x)
      x += dx; y += dy
    }
    if (run.length && x >= 0 && x < RV && y >= 0 && y < RV && b[y * RV + x] === seat) out.push(...run)
  }
  return out
}
const legalMask = (b: (Seat | null)[], seat: Seat) => b.map((_, i) => flips(b, i, seat).length > 0)
export const G04: GameDef<G04S> = {
  id: "G04",
  group: "board",
  init(_r, first) {
    const b: (Seat | null)[] = Array(RV * RV).fill(null)
    b[14] = other(first); b[21] = other(first); b[15] = first; b[20] = first
    return { b, turn: first, passed: false, over: false }
  },
  move(s, seat, m) {
    if (s.over) return E.OVER
    if (s.turn !== seat) return E.TURN
    const c = int(obj(m).cell, 0, RV * RV - 1)
    if (c === null) return E.BAD
    const f = flips(s.b, c, seat)
    if (!f.length) return E.BAD
    s.b[c] = seat
    for (const i of f) s.b[i] = seat
    s.passed = false
    const nxt = other(seat)
    if (legalMask(s.b, nxt).some(Boolean)) s.turn = nxt
    else if (legalMask(s.b, seat).some(Boolean)) s.passed = true
    else s.over = true
    return null
  },
  view: (s) => ({ b: s.b, turn: s.turn, legal: s.over ? s.b.map(() => false) : legalMask(s.b, s.turn), passed: s.passed, over: s.over }),
  turn: (s) => (s.over ? null : s.turn),
  outcome(s) {
    if (!s.over) return { done: false }
    return { done: true, winner: byHigher(s.b.filter((x) => x === 0).length, s.b.filter((x) => x === 1).length) }
  },
}

/* G05 Last stone (misère Nim) ------------------------------------------
 * View { piles, turn, loser }. Move { pile, count }.
 * (inferred) Starting piles are 3, 4 and 5. */
interface G05S { piles: number[]; turn: Seat; loser: Seat | null }
export const G05: GameDef<G05S> = {
  id: "G05",
  group: "board",
  init: (_r, first) => ({ piles: [3, 4, 5], turn: first, loser: null }),
  move(s, seat, m) {
    if (s.loser !== null) return E.OVER
    if (s.turn !== seat) return E.TURN
    const o = obj(m)
    const p = int(o.pile, 0, s.piles.length - 1)
    if (p === null) return E.BAD
    const n = int(o.count, 1, s.piles[p])
    if (n === null) return E.BAD
    s.piles[p] -= n
    if (s.piles.every((x) => x === 0)) s.loser = seat
    else s.turn = other(seat)
    return null
  },
  view: (s) => ({ piles: s.piles, turn: s.turn, loser: s.loser }),
  turn: (s) => (s.loser !== null ? null : s.turn),
  outcome: (s) => (s.loser === null ? { done: false } : { done: true, winner: other(s.loser) }),
}

/* G06 Memory pairs: 20 cards, faces 0..9 -------------------------------
 * View { cards (face or null), owner, up, lastMiss, turn, score }. Move { card }.
 * (inferred) A mismatched pair stays face up (as lastMiss) until the next card is flipped. */
const CARDS = 20
interface G06S { deck: number[]; owner: (Seat | null)[]; up: number[]; lastMiss: number[]; turn: Seat }
const g06score = (s: G06S): [number, number] => [s.owner.filter((x) => x === 0).length / 2, s.owner.filter((x) => x === 1).length / 2]
export const G06: GameDef<G06S> = {
  id: "G06",
  group: "board",
  init(r, first) {
    const faces = Array.from({ length: CARDS / 2 }, (_, i) => i)
    return { deck: shuffle(r, [...faces, ...faces]), owner: Array(CARDS).fill(null), up: [], lastMiss: [], turn: first }
  },
  move(s, seat, m) {
    if (this.outcome(s).done) return E.OVER
    if (s.turn !== seat) return E.TURN
    const c = int(obj(m).card, 0, CARDS - 1)
    if (c === null || s.owner[c] !== null || s.up.includes(c)) return E.BAD
    s.lastMiss = []
    s.up.push(c)
    if (s.up.length === 2) {
      const [a, b] = s.up
      if (s.deck[a] === s.deck[b]) { s.owner[a] = seat; s.owner[b] = seat }
      else { s.lastMiss = [a, b]; s.turn = other(seat) }
      s.up = []
    }
    return null
  },
  view: (s) => ({
    cards: s.deck.map((f, i) => (s.owner[i] !== null || s.up.includes(i) || s.lastMiss.includes(i) ? f : null)),
    owner: s.owner,
    up: s.up,
    lastMiss: s.lastMiss,
    turn: s.turn,
    score: g06score(s),
  }),
  turn: (s) => (G06.outcome(s).done ? null : s.turn),
  outcome(s): Outcome {
    if (s.owner.some((x) => x === null)) return { done: false }
    const [a, b] = g06score(s)
    return { done: true, winner: byHigher(a, b) }
  },
}

/* G08 Hidden grid: 7 x 7, lines of 4, 3 and 2, nine hits win -----------
 * View { ready, myLayout, turn, winner, myShots, theirShots, sunkTheirs, reveal }.
 * Moves { type:"place", ships:[{cells}x3] } and { type:"shoot", cell }. A hit keeps the turn. */
const HG = 7
const SHIPS = [4, 3, 2]
const TOTAL_HITS = 9
type Layout = { cells: number[] }[]
interface G08S { layout: [Layout | null, Layout | null]; shots: [number[], number[]]; turn: Seat }
/** Ships in order 4, 3, 2; each a straight horizontal or vertical run inside the grid; no overlap. */
export function validLayout(v: unknown): Layout | null {
  if (!Array.isArray(v) || v.length !== SHIPS.length) return null
  const used = new Set<number>()
  const out: Layout = []
  for (let k = 0; k < SHIPS.length; k++) {
    const cellsRaw = obj(v[k]).cells
    if (!Array.isArray(cellsRaw) || cellsRaw.length !== SHIPS[k]) return null
    const cells = cellsRaw.map((c) => int(c, 0, HG * HG - 1))
    if (cells.some((c) => c === null)) return null
    const cs = [...(cells as number[])].sort((a, b) => a - b)
    const row = Math.floor(cs[0] / HG)
    const horiz = cs.every((c, i) => c === cs[0] + i && Math.floor(c / HG) === row)
    const vert = cs.every((c, i) => c === cs[0] + i * HG)
    if (!horiz && !vert) return null
    for (const c of cs) { if (used.has(c)) return null; used.add(c) }
    out.push({ cells: cs })
  }
  return out
}
const isHit = (l: Layout | null, c: number) => Boolean(l?.some((sh) => sh.cells.includes(c)))
const g08hits = (s: G08S, shooter: Seat) => s.shots[shooter].filter((c) => isHit(s.layout[other(shooter)], c)).length
function g08winner(s: G08S): Seat | null {
  if (!s.layout[0] || !s.layout[1]) return null
  for (const seat of [0, 1] as Seat[]) if (g08hits(s, seat) >= TOTAL_HITS) return seat
  return null
}
export const G08: GameDef<G08S> = {
  id: "G08",
  group: "hidden",
  init: (_r, first) => ({ layout: [null, null], shots: [[], []], turn: first }),
  move(s, seat, m) {
    if (g08winner(s) !== null) return E.OVER
    const o = obj(m)
    if (o.type === "place") {
      if (s.layout[seat]) return E.LOCKED
      const l = validLayout(o.ships)
      if (!l) return E.BAD
      s.layout[seat] = l
      return null
    }
    if (o.type !== "shoot") return E.BAD
    if (!s.layout[0] || !s.layout[1]) return E.READY
    if (s.turn !== seat) return E.TURN
    const c = int(o.cell, 0, HG * HG - 1)
    if (c === null || s.shots[seat].includes(c)) return E.BAD
    s.shots[seat].push(c)
    if (!isHit(s.layout[other(seat)], c)) s.turn = other(seat)
    return null
  },
  view(s, seat) {
    const opp = other(seat)
    const winner = g08winner(s)
    const theirs = s.layout[opp]
    return {
      ready: [Boolean(s.layout[0]), Boolean(s.layout[1])],
      myLayout: s.layout[seat],
      turn: s.turn,
      winner,
      myShots: s.shots[seat].map((c) => ({ c, hit: isHit(theirs, c) })),
      theirShots: s.shots[opp],
      // Sunk ships are fully uncovered already, so sending their cells reveals nothing new.
      sunkTheirs: theirs ? theirs.filter((sh) => sh.cells.every((c) => s.shots[seat].includes(c))) : [],
      reveal: winner !== null ? [s.layout[0], s.layout[1]] : null,
    }
  },
  turn: (s) => (!s.layout[0] || !s.layout[1] ? "both" : g08winner(s) !== null ? null : s.turn),
  outcome(s) {
    const w = g08winner(s)
    return w === null ? { done: false } : { done: true, winner: w }
  },
}
