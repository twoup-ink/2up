import assert from "node:assert/strict"
import { test } from "node:test"

process.env.DB_FILE = ":memory:"

const { REGISTRY } = await import("../server/games/index.ts")
const { boxEdges } = await import("../server/games/board.ts")
const { buildSplitClue, fits, arguable } = await import("../server/games/talk.ts")
const { CITIES, CITY_CLUES, CITY_FACTS, STORIES, SCENES, ITEMS, PACK_ITEMS } = await import("../server/content.ts")
const { rng } = await import("../server/util.ts")
// The browser's own code: words typed in a game are locked there before they reach the server.
const { myKeys, shared, unlock } = await import("../web/src/e2e.ts")
const { sealMove } = await import("../web/src/gamecrypt.ts")
const KA = await myKeys("games-a"), KB = await myKeys("games-b")
const SECRET = [(await shared(KA, KB.pub)).secret, (await shared(KB, KA.pub)).secret]
/** Opens a locked text the way the partner's browser would. */
const open = async (box: string, seat: 0 | 1 = 1) => (await unlock(SECRET[seat], box))?.text

type Seat = 0 | 1
type V = Record<string, any>
function play(id: string, first: Seat = 0, seed = 42) {
  const r = rng(seed)
  const def = REGISTRY[id]
  const s = def.init(r, first)
  return {
    def,
    s,
    mv: (seat: Seat, m: unknown): string | null => def.move(s, seat, m, r),
    ok(seat: Seat, m: unknown) {
      const e = def.move(s, seat, m, r)
      assert.equal(e, null, `${id} move ${JSON.stringify(m)} by ${seat} failed: ${e}`)
    },
    /** A move as the browser sends it: typed words checked and locked first. Returns the error code, from either side. */
    async smv(seat: Seat, m: unknown): Promise<string | null> {
      const sealed = await sealMove(id, m, SECRET[seat])
      return "code" in sealed ? sealed.code : def.move(s, seat, sealed.move, r)
    },
    async sok(seat: Seat, m: unknown) {
      const e = await this.smv(seat, m)
      assert.equal(e, null, `${id} move ${JSON.stringify(m)} by ${seat} failed: ${e}`)
    },
    out: () => def.outcome(s),
    view: (seat: Seat) => def.view(s, seat) as V,
    keys: (seat: Seat) => Object.keys(def.view(s, seat)).sort(),
  }
}
const sorted = (a: string[]) => [...a].sort()
const has = (v: unknown, needle: string) => JSON.stringify(v).includes(needle)

test("catalog: 18 games, language flags and groups", () => {
  assert.equal(Object.keys(REGISTRY).length, 18)
  const lang = Object.values(REGISTRY).filter((d) => d.language).map((d) => d.id).sort()
  assert.deepEqual(lang, ["G10", "G13", "G14", "G15", "G17", "G18"])
  const group = (ids: string[]) => ids.map((id) => REGISTRY[id].group)
  assert.ok(group(["G01", "G02", "G03", "G04", "G05", "G06"]).every((g) => g === "board"))
  assert.ok(group(["G07", "G08", "G09"]).every((g) => g === "hidden"))
  assert.ok(group(["G10", "G11", "G12", "G13", "G14", "G15"]).every((g) => g === "conversation"))
  assert.ok(group(["G16", "G17", "G18"]).every((g) => g === "original"))
})

test("G01: view, turn, win line, draw, errors", () => {
  const g = play("G01", 0)
  assert.deepEqual(g.keys(0), ["b", "draw", "line", "turn", "winner"])
  assert.deepEqual(g.view(1), { b: Array(9).fill(null), turn: 0, winner: null, draw: false, line: [] })
  assert.equal(g.mv(1, { cell: 0 }), "NOT_YOUR_TURN")
  g.ok(0, { cell: 0 }); g.ok(1, { cell: 3 }); g.ok(0, { cell: 1 }); g.ok(1, { cell: 4 })
  assert.equal(g.mv(0, { cell: 1 }), "BAD_MOVE")
  assert.equal(g.mv(0, { cell: 9 }), "BAD_MOVE")
  assert.equal(g.mv(0, {}), "BAD_MOVE")
  g.ok(0, { cell: 2 })
  assert.deepEqual(g.out(), { done: true, winner: 0 })
  assert.equal(g.view(1).winner, 0)
  assert.deepEqual(g.view(1).line, [0, 1, 2])
  assert.equal(g.mv(1, { cell: 8 }), "GAME_OVER")
  const d = play("G01", 1)
  for (const [seat, c] of [[1, 0], [0, 1], [1, 2], [0, 4], [1, 3], [0, 5], [1, 7], [0, 6], [1, 8]] as [Seat, number][]) d.ok(seat, { cell: c })
  assert.deepEqual(d.out(), { done: true, winner: null })
  assert.equal(d.view(0).draw, true)
  assert.equal(d.view(0).b[0], 1)
})

test("G02: cols bottom-up, FULL_COLUMN, vertical win with [col,row] line", () => {
  const g = play("G02", 0)
  assert.deepEqual(g.keys(0), ["cols", "draw", "line", "turn", "winner"])
  assert.equal(g.view(0).cols.length, 7)
  for (let i = 0; i < 6; i++) g.ok(i % 2 === 0 ? 0 : 1, { col: 3 })
  assert.deepEqual(g.view(0).cols[3], [0, 1, 0, 1, 0, 1])
  assert.equal(g.mv(0, { col: 3 }), "FULL_COLUMN")
  assert.equal(g.mv(1, { col: 0 }), "NOT_YOUR_TURN")
  assert.equal(g.mv(0, { col: 7 }), "BAD_MOVE")
  const w = play("G02", 0)
  for (let i = 0; i < 3; i++) { w.ok(0, { col: 0 }); w.ok(1, { col: 1 }) }
  w.ok(0, { col: 0 })
  assert.deepEqual(w.out(), { done: true, winner: 0 })
  assert.deepEqual(sorted(w.view(1).line.map((x: number[]) => x.join())), ["0,0", "0,1", "0,2", "0,3"])
  assert.equal(w.mv(1, { col: 2 }), "GAME_OVER")
  // Full board with no line is a draw: search random games for one.
  const r = rng(3)
  let drew = false
  for (let n = 0; n < 50000 && !drew; n++) {
    const d = play("G02", 0, n)
    while (!d.out().done) {
      const v = d.view(0)
      const open = [0, 1, 2, 3, 4, 5, 6].filter((c) => v.cols[c].length < 6)
      d.ok(v.turn, { col: open[Math.floor(r() * open.length)] })
    }
    if (d.out().winner === null) {
      drew = true
      const v = d.view(1)
      assert.equal(v.draw, true)
      assert.equal(v.winner, null)
      assert.ok(v.cols.every((c: unknown[]) => c.length === 6))
    } else assert.equal(d.view(0).winner, d.out().winner)
  }
  assert.ok(drew, "found a drawn game")
})

test("G03: 24 edges, spec indexing, extra turn on box, most boxes wins", () => {
  assert.deepEqual(boxEdges(0), [0, 3, 12, 13])
  assert.deepEqual(boxEdges(4), [4, 7, 17, 18])
  assert.deepEqual(boxEdges(8), [8, 11, 22, 23])
  const g = play("G03", 0)
  assert.deepEqual(g.keys(0), ["boxes", "edges", "score", "turn"])
  assert.equal(g.view(0).edges.length, 24)
  assert.equal(g.view(0).boxes.length, 9)
  g.ok(0, { edge: 0 }); g.ok(1, { edge: 3 }); g.ok(0, { edge: 12 })
  assert.equal(g.mv(0, { edge: 13 }), "NOT_YOUR_TURN")
  g.ok(1, { edge: 13 })
  assert.equal(g.view(0).boxes[0], 1)
  assert.deepEqual(g.view(0).score, [0, 1])
  assert.equal(g.view(0).turn, 1, "closing a box keeps the turn")
  assert.equal(g.mv(1, { edge: 13 }), "BAD_MOVE")
  assert.equal(g.mv(1, { edge: 24 }), "BAD_MOVE")
  let guard = 0
  while (!g.out().done && guard++ < 100) {
    const v = g.view(0)
    const e = v.edges.findIndex((x: unknown) => x === null)
    g.ok(v.turn, { edge: e })
  }
  const v = g.view(0)
  assert.ok(v.edges.every((x: unknown) => x !== null))
  const [a, b] = v.score
  assert.equal(a + b, 9)
  assert.deepEqual(g.out(), { done: true, winner: a > b ? 0 : 1 })
  assert.equal(g.mv(0, { edge: 0 }), "GAME_OVER")
})

test("G04: 6x6, centre start, legal mask for the mover, plays to the end", () => {
  const g = play("G04", 1)
  assert.deepEqual(g.keys(0), ["b", "legal", "over", "passed", "turn"])
  const v = g.view(0)
  assert.equal(v.b.length, 36)
  assert.deepEqual([v.b[14], v.b[15], v.b[20], v.b[21]], [0, 1, 1, 0])
  assert.equal(v.b.filter((x: unknown) => x !== null).length, 4)
  assert.equal(v.legal.length, 36)
  assert.deepEqual(v.legal.map((x: boolean, i: number) => (x ? i : -1)).filter((i: number) => i >= 0), [8, 13, 22, 27])
  assert.deepEqual(g.view(0).legal, g.view(1).legal, "legal is for the player to move, same for both viewers")
  assert.equal(g.mv(0, { cell: 9 }), "NOT_YOUR_TURN")
  assert.equal(g.mv(1, { cell: 0 }), "BAD_MOVE")
  const r = rng(7)
  let guard = 0
  while (!g.out().done && guard++ < 100) {
    const cur = g.view(0)
    const moves = cur.legal.map((x: boolean, i: number) => (x ? i : -1)).filter((i: number) => i >= 0)
    g.ok(cur.turn, { cell: moves[Math.floor(r() * moves.length)] })
  }
  const end = g.view(0)
  assert.equal(end.over, true)
  assert.ok(end.legal.every((x: boolean) => !x))
  const a = end.b.filter((x: unknown) => x === 0).length, b = end.b.filter((x: unknown) => x === 1).length
  assert.deepEqual(g.out(), { done: true, winner: a === b ? null : a > b ? 0 : 1 })
  assert.equal(g.mv(end.turn, { cell: 0 }), "GAME_OVER")
})

test("G05: pile/count move, taking the last stone loses", () => {
  const g = play("G05", 0)
  assert.deepEqual(g.keys(0), ["loser", "piles", "turn"])
  assert.deepEqual(g.view(0), { piles: [3, 4, 5], turn: 0, loser: null })
  assert.equal(g.mv(0, { pile: 0, count: 4 }), "BAD_MOVE")
  assert.equal(g.mv(0, { pile: 3, count: 1 }), "BAD_MOVE")
  assert.equal(g.mv(0, { pile: 0, take: 1 }), "BAD_MOVE")
  assert.equal(g.mv(1, { pile: 0, count: 1 }), "NOT_YOUR_TURN")
  g.ok(0, { pile: 0, count: 3 }); g.ok(1, { pile: 1, count: 4 }); g.ok(0, { pile: 2, count: 4 })
  assert.deepEqual(g.view(1).piles, [0, 0, 1])
  g.ok(1, { pile: 2, count: 1 })
  assert.equal(g.view(0).loser, 1)
  assert.deepEqual(g.out(), { done: true, winner: 0 })
  assert.equal(g.mv(0, { pile: 2, count: 1 }), "GAME_OVER")
})

test("G06: 20 cards / 10 faces, faces hidden until up, match keeps turn", () => {
  const g = play("G06", 0)
  assert.deepEqual(g.keys(0), ["cards", "lastMiss", "owner", "score", "turn", "up"])
  const deck: number[] = g.s.deck
  assert.equal(deck.length, 20)
  assert.deepEqual(sorted(deck.map(String)), sorted([...Array(10).keys(), ...Array(10).keys()].map(String)))
  assert.ok(g.view(0).cards.every((c: unknown) => c === null), "all face down at start")
  const a = 0, twin = deck.findIndex((f, i) => i !== a && f === deck[a]), miss = deck.findIndex((f) => f !== deck[a])
  g.ok(0, { card: a })
  for (const seat of [0, 1] as Seat[]) {
    const v = g.view(seat)
    assert.deepEqual(v.up, [a])
    assert.equal(v.cards[a], deck[a])
    assert.equal(v.cards.filter((c: unknown) => c !== null).length, 1)
  }
  assert.equal(g.mv(0, { card: a }), "BAD_MOVE")
  assert.equal(g.mv(1, { card: twin }), "NOT_YOUR_TURN")
  g.ok(0, { card: twin })
  assert.deepEqual(g.view(1).score, [1, 0])
  assert.equal(g.view(1).turn, 0)
  assert.equal(g.view(1).owner[a], 0)
  const b = deck.findIndex((_, i) => g.s.owner[i] === null && i !== miss && deck[i] !== deck[miss])
  g.ok(0, { card: miss }); g.ok(0, { card: b })
  const v = g.view(1)
  assert.deepEqual(sorted(v.lastMiss.map(String)), sorted([miss, b].map(String)))
  assert.equal(v.turn, 1)
  assert.deepEqual(v.up, [])
  assert.equal(v.cards.filter((c: unknown) => c !== null).length, 4)
  // Next flip hides the mismatched pair again.
  const c = deck.findIndex((_, i) => g.s.owner[i] === null && i !== miss && i !== b)
  g.ok(1, { card: c })
  assert.equal(g.view(0).cards[miss], null)
  assert.equal(g.view(0).cards[b], null)
  assert.deepEqual(g.view(0).lastMiss, [])
  // Finish with perfect memory.
  let guard = 0
  while (!g.out().done && guard++ < 100) {
    const cur = g.view(0)
    if (cur.up.length === 1) {
      const u = cur.up[0]
      g.ok(cur.turn, { card: deck.findIndex((f, i) => i !== u && f === deck[u]) })
    } else {
      g.ok(cur.turn, { card: g.s.owner.findIndex((o: unknown) => o === null) })
    }
  }
  const [p0, p1] = g.view(0).score
  assert.equal(p0 + p1, 10)
  assert.deepEqual(g.out(), { done: true, winner: p0 === p1 ? null : p0 > p1 ? 0 : 1 })
  assert.equal(g.mv(0, { card: 0 }), "GAME_OVER")
})

test("G07: hidden lock, GAME_LOCKED, seat-indexed history, first to two", () => {
  const g = play("G07")
  assert.deepEqual(g.keys(0), ["history", "mine", "score", "theirsLocked"])
  g.ok(0, { sign: "rock" })
  assert.equal(g.mv(0, { sign: "paper" }), "GAME_LOCKED")
  assert.equal(g.mv(1, { sign: "lizard" }), "BAD_MOVE")
  assert.deepEqual(g.view(0), { score: [0, 0], mine: "rock", theirsLocked: false, history: [] })
  assert.deepEqual(g.view(1), { score: [0, 0], mine: null, theirsLocked: true, history: [] })
  assert.ok(!has(g.view(1), "rock"), "other seat's sign never leaks before reveal")
  g.ok(1, { sign: "rock" })
  assert.deepEqual(g.view(0).history, [["rock", "rock"]])
  assert.deepEqual(g.view(0).score, [0, 0])
  assert.equal(g.def.round!(g.s), 1)
  g.ok(1, { sign: "paper" }); g.ok(0, { sign: "rock" })
  assert.deepEqual(g.view(0).history[1], ["rock", "paper"])
  assert.deepEqual(g.view(1).score, [0, 1])
  g.ok(0, { sign: "scissors" }); g.ok(1, { sign: "paper" })
  assert.deepEqual(g.view(0).score, [1, 1])
  g.ok(0, { sign: "paper" }); g.ok(1, { sign: "scissors" })
  assert.deepEqual(g.out(), { done: true, winner: 1 })
  assert.equal(g.mv(0, { sign: "rock" }), "GAME_OVER")
})

test("G08: layout validation, NOT_READY, hit keeps turn, nine hits win, hidden layout", () => {
  const A = [{ cells: [0, 1, 2, 3] }, { cells: [7, 14, 21] }, { cells: [40, 41] }]
  const B = [{ cells: [42, 43, 44, 45] }, { cells: [6, 13, 20] }, { cells: [24, 25] }]
  const g = play("G08", 0)
  assert.deepEqual(g.keys(0), ["myLayout", "myShots", "ready", "reveal", "sunkTheirs", "theirShots", "turn", "winner"])
  assert.equal(g.mv(0, { type: "place", ships: [{ cells: [5, 6, 7, 8] }, A[1], A[2]] }), "BAD_MOVE", "row wrap")
  assert.equal(g.mv(0, { type: "place", ships: [A[2], A[1], A[0]] }), "BAD_MOVE", "order 4,3,2")
  assert.equal(g.mv(0, { type: "place", ships: [A[0], { cells: [1, 8, 15] }, A[2]] }), "BAD_MOVE", "overlap")
  assert.equal(g.mv(0, { type: "place", ships: [A[0], { cells: [8, 16, 24] }, A[2]] }), "BAD_MOVE", "diagonal")
  assert.equal(g.mv(0, { type: "place", ships: [A[0], A[1], { cells: [48, 49] }] }), "BAD_MOVE", "out of grid")
  g.ok(0, { type: "place", ships: A })
  assert.equal(g.mv(0, { type: "place", ships: A }), "GAME_LOCKED")
  assert.equal(g.mv(0, { type: "shoot", cell: 42 }), "NOT_READY")
  assert.deepEqual(g.view(0).ready, [true, false])
  assert.deepEqual(g.view(0).myLayout, A)
  assert.equal(g.view(1).myLayout, null)
  assert.ok(!has(g.view(1), "[0,1,2,3]"), "opponent layout never sent")
  g.ok(1, { type: "place", ships: [{ cells: [45, 44, 43, 42] }, B[1], B[2]] })
  assert.deepEqual(g.view(1).myLayout[0], B[0], "cells stored sorted")
  assert.equal(g.mv(1, { type: "shoot", cell: 0 }), "NOT_YOUR_TURN")
  assert.equal(g.mv(0, { type: "fire", cell: 0 }), "BAD_MOVE")
  g.ok(0, { type: "shoot", cell: 42 })
  assert.equal(g.view(0).turn, 0, "hit keeps the turn")
  assert.deepEqual(g.view(0).myShots, [{ c: 42, hit: true }])
  assert.deepEqual(g.view(1).theirShots, [42])
  assert.equal(g.mv(0, { type: "shoot", cell: 42 }), "BAD_MOVE")
  g.ok(0, { type: "shoot", cell: 30 })
  assert.equal(g.view(0).turn, 1)
  assert.deepEqual(g.view(0).myShots[1], { c: 30, hit: false })
  assert.ok(!has(g.view(0), "[42,43,44,45]"))
  g.ok(1, { type: "shoot", cell: 48 })
  for (const c of [43, 44, 45]) g.ok(0, { type: "shoot", cell: c })
  assert.equal(g.view(0).sunkTheirs.length, 1)
  assert.equal(g.view(1).sunkTheirs.length, 0)
  for (const c of [6, 13, 20, 24]) g.ok(0, { type: "shoot", cell: c })
  assert.equal(g.out().done, false)
  assert.equal(g.view(0).reveal, null)
  g.ok(0, { type: "shoot", cell: 25 })
  assert.deepEqual(g.out(), { done: true, winner: 0 })
  assert.equal(g.view(1).winner, 0)
  assert.deepEqual(g.view(1).reveal[0], A)
  assert.equal(g.view(0).sunkTheirs.length, 3)
  assert.equal(g.mv(1, { type: "shoot", cell: 1 }), "GAME_OVER")
})

test("G09: lock, NOT_READY, hints, solved counts, fewest guesses wins, hidden secret", () => {
  const g = play("G09", 0)
  assert.deepEqual(g.keys(0), ["guesses", "mySecret", "over", "ready", "reveal", "solved", "turn"])
  assert.equal(g.mv(0, { type: "lock", n: 0 }), "BAD_MOVE")
  assert.equal(g.mv(0, { type: "lock", n: 101 }), "BAD_MOVE")
  g.ok(0, { type: "lock", n: 37 })
  assert.equal(g.mv(0, { type: "lock", n: 38 }), "GAME_LOCKED")
  assert.equal(g.mv(0, { type: "guess", n: 50 }), "NOT_READY")
  assert.equal(g.view(0).mySecret, 37)
  assert.equal(g.view(1).mySecret, null)
  assert.deepEqual(g.view(1).ready, [true, false])
  assert.ok(!has(g.view(1), "37"))
  g.ok(1, { type: "lock", n: 80 })
  assert.equal(g.mv(1, { type: "guess", n: 50 }), "NOT_YOUR_TURN")
  g.ok(0, { type: "guess", n: 50 })
  assert.deepEqual(g.view(1).guesses[0], [{ n: 50, hint: "higher" }])
  g.ok(1, { type: "guess", n: 37 })
  assert.deepEqual(g.view(0).solved, [null, 1])
  assert.equal(g.view(0).turn, 0, "turn stays with the unsolved seat")
  g.ok(0, { type: "guess", n: 90 })
  assert.deepEqual(g.view(0).guesses[0][1], { n: 90, hint: "lower" })
  assert.equal(g.view(0).turn, 0)
  assert.equal(g.mv(1, { type: "guess", n: 1 }), "NOT_YOUR_TURN")
  assert.equal(g.view(0).reveal, null)
  g.ok(0, { type: "guess", n: 80 })
  const v = g.view(1)
  assert.deepEqual(v.solved, [3, 1])
  assert.equal(v.over, true)
  assert.deepEqual(v.reveal, [37, 80])
  assert.deepEqual(g.out(), { done: true, winner: 1 })
  assert.equal(g.mv(0, { type: "guess", n: 80 }), "GAME_OVER")
})

test("G10: 6 rounds, giver-only scene/offered, EMOJI_ONLY, locked clue, options include scene", async () => {
  const g = play("G10", 1)
  const sceneIds = SCENES.map((x) => x.id as string)
  let score = 0
  for (let round = 0; round < 6; round++) {
    const giver = (round % 2 === 0 ? 1 : 0) as Seat
    const guesser = (1 - giver) as Seat
    const gv = g.view(giver), qv = g.view(guesser)
    assert.equal(gv.round, round)
    assert.equal(gv.giver, giver)
    assert.deepEqual(Object.keys(gv).sort(), ["clue", "giver", "last", "offered", "results", "round", "scene", "sceneChosen"])
    assert.deepEqual(Object.keys(qv).sort(), ["clue", "giver", "last", "options", "results", "round", "sceneChosen"])
    assert.ok(gv.offered.length === 3 && gv.offered.every((x: string) => sceneIds.includes(x)))
    assert.equal(g.mv(guesser, { type: "scene", scene: gv.offered[0] }), "NOT_YOUR_TURN")
    assert.equal(g.mv(giver, { type: "scene", scene: "s99" }), "BAD_MOVE")
    assert.equal(await g.smv(giver, { type: "clue", text: "🍕" }), "BAD_MOVE", "clue before scene")
    const scene = gv.offered[1]
    g.ok(giver, { type: "scene", scene })
    assert.equal(g.mv(giver, { type: "scene", scene: gv.offered[0] }), "GAME_LOCKED")
    assert.equal(g.view(giver).scene, scene)
    assert.equal(g.view(guesser).sceneChosen, true)
    assert.ok(!has({ ...g.view(guesser), last: null }, `"${scene}"`), "guesser never sees the scene or offered")
    assert.equal(g.view(guesser).scene, undefined)
    assert.equal(g.mv(guesser, { type: "guess", option: scene }), "NOT_YOUR_TURN", "guess before clue")
    assert.equal(await g.smv(giver, { type: "clue", text: "abc" }), "EMOJI_ONLY")
    assert.equal(await g.smv(giver, { type: "clue", text: "🍕🍕🍕🍕🍕🍕" }), "EMOJI_ONLY")
    assert.equal(await g.smv(giver, { type: "clue", text: "" }), "EMOJI_ONLY")
    assert.equal(g.mv(giver, { type: "clue", text: "🌧️🏠☕" }), "BAD_MOVE", "the server takes a locked clue only")
    await g.sok(giver, { type: "clue", text: "🌧️🏠☕" })
    assert.equal(await g.smv(giver, { type: "clue", text: "🌧️" }), "GAME_LOCKED")
    const opts = g.view(guesser).options
    assert.equal(opts.length, 4)
    assert.equal(new Set(opts).size, 4)
    assert.ok(opts.includes(scene))
    assert.equal(await open(g.view(guesser).clue, guesser), "🌧️🏠☕")
    assert.ok(!has(g.s, "🌧"), "the server holds the clue locked")
    assert.equal(g.view(giver).options, undefined)
    assert.equal(g.mv(giver, { type: "guess", option: scene }), "NOT_YOUR_TURN")
    const pickRight = round % 3 !== 0
    const guess = pickRight ? scene : opts.find((o: string) => o !== scene)
    if (pickRight) score++
    g.ok(guesser, { type: "guess", option: guess })
    const last = g.view(0).last
    assert.equal(await open(last.clue), "🌧️🏠☕")
    assert.deepEqual([last.guess, last.scene], [guess, scene])
    assert.equal(g.view(1).results.at(-1), pickRight)
    assert.equal(g.def.round!(g.s), round + 1)
  }
  assert.equal(g.view(0).round, 6)
  assert.deepEqual(g.out(), { done: true, coop: "done", score })
  assert.equal(g.mv(0, { type: "scene", scene: "s1" }), "GAME_OVER")
})

test("G11: six questions, choice ids, hidden lock, agreements score", () => {
  const g = play("G11")
  assert.deepEqual(g.keys(0), ["history", "i", "mine", "q", "theirsLocked"])
  const qs = new Set<string>()
  for (let i = 0; i < 6; i++) {
    const q = g.view(0).q
    assert.match(q, /^q([1-9]|10)$/)
    qs.add(q)
    assert.equal(g.view(1).i, i)
    assert.equal(g.mv(0, { choice: "q99a" }), "BAD_MOVE")
    g.ok(0, { choice: `${q}a` })
    assert.equal(g.mv(0, { choice: `${q}b` }), "GAME_LOCKED")
    assert.equal(g.view(0).mine, `${q}a`)
    assert.equal(g.view(1).mine, null)
    assert.equal(g.view(1).theirsLocked, true)
    assert.ok(!has(g.view(1), `${q}a`))
    g.ok(1, { choice: i < 4 ? `${q}a` : `${q}b` })
    assert.deepEqual(g.view(0).history[i], [`${q}a`, i < 4 ? `${q}a` : `${q}b`])
  }
  assert.equal(qs.size, 6)
  assert.equal(g.view(0).q, null)
  assert.equal(g.view(0).i, 6)
  assert.deepEqual(g.out(), { done: true, coop: "done", score: 4 })
  assert.equal(g.mv(0, { choice: "q1a" }), "GAME_OVER")
})

test("G12: six statements, ratings, {a,b,gap} history, exact matches score", () => {
  const g = play("G12")
  assert.deepEqual(g.keys(0), ["history", "i", "mine", "statement", "theirsLocked"])
  const ratings: [number, number][] = [[1, 1], [5, 3], [2, 4], [3, 3], [4, 4], [5, 1]]
  for (let i = 0; i < 6; i++) {
    assert.match(g.view(0).statement, /^t([1-9]|10)$/)
    assert.equal(g.mv(0, { rating: 6 }), "BAD_MOVE")
    assert.equal(g.mv(0, { rating: 2.5 }), "BAD_MOVE")
    g.ok(1, { rating: ratings[i][1] })
    assert.equal(g.mv(1, { rating: 1 }), "GAME_LOCKED")
    assert.equal(g.view(0).mine, null)
    assert.equal(g.view(0).theirsLocked, true)
    assert.equal(g.view(1).mine, ratings[i][1])
    g.ok(0, { rating: ratings[i][0] })
    const [a, b] = ratings[i]
    assert.deepEqual(g.view(1).history[i], { a, b, gap: Math.abs(a - b) })
  }
  assert.equal(g.view(1).statement, null)
  assert.deepEqual(g.out(), { done: true, coop: "done", score: 3 })
  assert.equal(g.mv(0, { rating: 1 }), "GAME_OVER")
})

test("G13: locked words, REPEAT_WORD, CONTENT_HELD, case-insensitive match by tag, eight attempts", async () => {
  const g = play("G13")
  assert.deepEqual(g.keys(0), ["attempts", "mine", "theirsLocked", "trail", "won"])
  assert.equal(await g.smv(0, { word: "visit example.com" }), "CONTENT_HELD")
  assert.equal(await g.smv(0, { word: "example.com" }), "CONTENT_HELD")
  assert.equal(await g.smv(0, { word: "two words" }), "BAD_MOVE")
  assert.equal(await g.smv(0, { word: "" }), "BAD_MOVE")
  assert.equal(await g.smv(0, { word: "a".repeat(31) }), "BAD_MOVE")
  assert.equal(g.mv(0, { word: "Apple" }), "BAD_MOVE", "the server takes a locked word only")
  await g.sok(0, { word: "Apple" })
  assert.equal(await g.smv(0, { word: "pear" }), "GAME_LOCKED")
  assert.equal(g.view(1).mine, null)
  assert.equal(g.view(1).theirsLocked, true)
  assert.equal(await open(g.view(0).mine, 0), "apple")
  await g.sok(1, { word: "banana" })
  const first = g.view(0).trail[0]
  assert.deepEqual([await open(first[0]), await open(first[1], 0)], ["apple", "banana"])
  assert.ok(!has(g.s, "apple") && !has(g.s, "banana"), "the server holds the words locked")
  assert.equal(g.view(0).attempts, 1)
  assert.equal(await g.smv(0, { word: "BANANA" }), "REPEAT_WORD")
  assert.equal(await g.smv(1, { word: "apple" }), "REPEAT_WORD")
  await g.sok(0, { word: "Fruit" }); await g.sok(1, { word: " fruit " })
  assert.equal(g.view(0).won, true)
  assert.deepEqual(g.out(), { done: true, coop: "win", score: 2 })
  assert.equal(await g.smv(0, { word: "x" }), "GAME_OVER")
  const l = play("G13")
  for (let i = 0; i < 8; i++) { await l.sok(0, { word: `a${i}` }); await l.sok(1, { word: `b${i}` }) }
  assert.equal(l.view(0).attempts, 8)
  assert.deepEqual(l.out(), { done: true, coop: "lose" })
})

test("G14: write/guess, lie hidden until log, scoring, CONTENT_HELD, four rounds", async () => {
  const g = play("G14", 0)
  assert.deepEqual(g.keys(0), ["log", "round", "score", "statements", "writer"])
  const st = ["I have two cats", "I lived in Peru", "I can juggle"]
  assert.equal(await g.smv(1, { type: "write", statements: st, lie: 1 }), "NOT_YOUR_TURN")
  assert.equal(g.mv(1, { type: "guess", index: 0 }), "NOT_YOUR_TURN", "guess before statements")
  assert.equal(await g.smv(0, { type: "write", statements: ["ab", st[1], st[2]], lie: 1 }), "BAD_MOVE")
  assert.equal(await g.smv(0, { type: "write", statements: [st[0], "x".repeat(81), st[2]], lie: 1 }), "BAD_MOVE")
  assert.equal(await g.smv(0, { type: "write", statements: st, lie: 3 }), "BAD_MOVE")
  assert.equal(await g.smv(0, { type: "write", statements: [st[0], "see https://x.io now", st[2]], lie: 1 }), "CONTENT_HELD")
  await g.sok(0, { type: "write", statements: st, lie: 1 })
  assert.equal(await g.smv(0, { type: "write", statements: st, lie: 0 }), "GAME_LOCKED")
  for (const seat of [0, 1] as Seat[]) {
    assert.deepEqual(await Promise.all(g.view(seat).statements.map((x: string) => open(x, seat))), st)
    assert.ok(!has(g.view(seat), "lie"), "lie index never sent during the round")
  }
  assert.equal(g.mv(0, { type: "guess", index: 1 }), "NOT_YOUR_TURN")
  assert.equal(g.mv(1, { type: "guess", index: 3 }), "BAD_MOVE")
  g.ok(1, { type: "guess", index: 1 })
  const [entry] = g.view(0).log
  assert.deepEqual(await Promise.all(entry.statements.map((x: string) => open(x))), st)
  assert.deepEqual([entry.writer, entry.lie, entry.guess, g.view(0).log.length], [0, 1, 1, 1])
  assert.ok(!has(g.s, "Peru"), "the server holds the statements locked")
  assert.equal(g.def.move(play("G14", 0).s, 0, { type: "write", statements: st, lie: 1 }, rng(1)), "BAD_MOVE", "the server takes locked statements only")
  assert.deepEqual(g.view(0).score, [0, 1])
  assert.equal(g.view(0).writer, 1)
  assert.equal(g.view(0).round, 1)
  assert.equal(g.view(0).statements, null)
  await g.sok(1, { type: "write", statements: st, lie: 0 }); g.ok(0, { type: "guess", index: 2 })
  assert.deepEqual(g.view(1).score, [0, 2])
  await g.sok(0, { type: "write", statements: st, lie: 2 }); g.ok(1, { type: "guess", index: 0 })
  await g.sok(1, { type: "write", statements: st, lie: 2 }); g.ok(0, { type: "guess", index: 2 })
  assert.deepEqual(g.view(1).score, [2, 2])
  assert.equal(g.view(1).round, 4)
  assert.deepEqual(g.out(), { done: true, winner: null })
  assert.equal(await g.smv(0, { type: "write", statements: st, lie: 0 }), "GAME_OVER")
})

test("G15: chooser-only secret, answers, REPEAT_GUESS, 20-answer final guess, two rounds", () => {
  const g = play("G15", 0)
  const secretIds = ITEMS.map((x) => x.id as string)
  const cv = g.view(0), gv = g.view(1)
  assert.deepEqual(Object.keys(cv).sort(), ["answers", "chooser", "chosen", "log", "offered", "round", "roundWins", "secret", "wrong"])
  assert.deepEqual(Object.keys(gv).sort(), ["answers", "chooser", "chosen", "log", "round", "roundWins", "wrong"])
  assert.ok(cv.offered.length >= 2 && cv.offered.every((x: string) => secretIds.includes(x)))
  assert.equal(g.mv(1, { type: "guess", secret: "x1" }), "NOT_READY")
  assert.equal(g.mv(1, { type: "choose", secret: cv.offered[0] }), "NOT_YOUR_TURN")
  assert.equal(g.mv(0, { type: "choose", secret: "x99" }), "BAD_MOVE")
  const secret = cv.offered[0]
  g.ok(0, { type: "choose", secret })
  assert.equal(g.mv(0, { type: "choose", secret: cv.offered[1] }), "GAME_LOCKED")
  assert.equal(g.view(0).secret, secret)
  assert.equal(g.view(1).chosen, true)
  assert.ok(!has(g.view(1), `"${secret}"`), "guesser never sees the secret")
  assert.equal(g.mv(1, { type: "answer", answer: "yes" }), "NOT_YOUR_TURN")
  assert.equal(g.mv(0, { type: "answer", answer: "maybe" }), "BAD_MOVE")
  assert.equal(g.mv(0, { type: "guess", secret }), "NOT_YOUR_TURN")
  g.ok(0, { type: "answer", answer: "sometimes" })
  assert.deepEqual(g.view(1).answers, ["sometimes"])
  const wrong = secretIds.find((x) => x !== secret)!
  g.ok(1, { type: "guess", secret: wrong })
  assert.deepEqual(g.view(1).wrong, [wrong])
  assert.equal(g.mv(1, { type: "guess", secret: wrong }), "REPEAT_GUESS")
  g.ok(1, { type: "guess", secret })
  let v = g.view(0)
  assert.deepEqual(v.log, [{ secret, guessed: true }])
  assert.deepEqual(v.roundWins, [0, 1])
  assert.equal(v.round, 1)
  assert.equal(v.chooser, 1)
  assert.equal(v.offered, undefined, "seat 0 is now the guesser")
  assert.deepEqual(v.answers, [])
  assert.deepEqual(v.wrong, [])
  // Round 2: twenty answers, then a wrong final guess gives the round to the chooser.
  const s2 = g.view(1).offered[0]
  g.ok(1, { type: "choose", secret: s2 })
  for (let i = 0; i < 20; i++) g.ok(1, { type: "answer", answer: "no" })
  assert.equal(g.mv(1, { type: "answer", answer: "no" }), "BAD_MOVE")
  g.ok(0, { type: "guess", secret: secretIds.find((x) => x !== s2)! })
  v = g.view(0)
  assert.deepEqual(v.roundWins, [0, 2])
  assert.deepEqual(v.log[1], { secret: s2, guessed: false })
  assert.equal(v.round, 2)
  assert.deepEqual(g.out(), { done: true, winner: 1 })
  assert.equal(g.mv(0, { type: "guess", secret: "x1" }), "GAME_OVER")
})

test("G16: select/propose, server sorts items, dest hidden until both packed, win and lose", () => {
  const g = play("G16")
  assert.deepEqual(g.keys(0), ["attempts", "dest", "history", "myProp", "mySel", "objects", "sel", "theirPropLocked", "theirSelLocked", "won"])
  assert.deepEqual(g.view(0).objects, PACK_ITEMS.map((x) => x.id))
  assert.equal(g.mv(0, { type: "select", items: ["o1", "o2"] }), "BAD_MOVE")
  assert.equal(g.mv(0, { type: "select", items: ["o1", "o1", "o2"] }), "BAD_MOVE")
  assert.equal(g.mv(0, { type: "select", items: ["o1", "o2", "o9"] }), "BAD_MOVE")
  assert.equal(g.mv(0, { type: "pack", items: ["o1", "o2", "o3"] }), "BAD_MOVE")
  g.ok(0, { type: "select", items: ["o3", "o1", "o2"] })
  assert.deepEqual(g.view(0).mySel, ["o1", "o2", "o3"])
  assert.equal(g.mv(0, { type: "select", items: ["o4", "o5", "o6"] }), "GAME_LOCKED")
  assert.equal(g.mv(0, { type: "propose", items: ["o1", "o2", "o3"] }), "NOT_READY")
  const v1 = g.view(1)
  assert.equal(v1.mySel, null)
  assert.equal(v1.theirSelLocked, true)
  assert.equal(v1.dest, null)
  assert.equal(v1.sel, null)
  assert.ok(!has({ ...v1, objects: null }, "o3"), "other seat's pack never leaks")
  g.ok(1, { type: "select", items: ["o8", "o5", "o6"] })
  const v = g.view(0)
  assert.match(v.dest, /^d[1-4]$/)
  assert.deepEqual(v.sel, [["o1", "o2", "o3"], ["o5", "o6", "o8"]])
  g.ok(0, { type: "propose", items: ["o5", "o1", "o3"] })
  assert.equal(g.mv(0, { type: "propose", items: ["o1", "o2", "o3"] }), "GAME_LOCKED")
  assert.deepEqual(g.view(0).myProp, ["o1", "o3", "o5"])
  assert.equal(g.view(1).myProp, null)
  assert.equal(g.view(1).theirPropLocked, true)
  g.ok(1, { type: "propose", items: ["o3", "o5", "o1"] })
  const w = g.view(1)
  assert.deepEqual(w.history, [[["o1", "o3", "o5"], ["o1", "o3", "o5"]]])
  assert.equal(w.history[0][0].join(), w.history[0][1].join())
  assert.equal(w.won, true)
  assert.equal(w.attempts, 1)
  assert.deepEqual(g.out(), { done: true, coop: "win" })
  assert.equal(g.mv(0, { type: "propose", items: ["o1", "o2", "o3"] }), "GAME_OVER")
  const l = play("G16")
  l.ok(0, { type: "select", items: ["o1", "o2", "o3"] }); l.ok(1, { type: "select", items: ["o1", "o2", "o3"] })
  for (let i = 0; i < 3; i++) { l.ok(0, { type: "propose", items: ["o1", "o2", "o3"] }); l.ok(1, { type: "propose", items: ["o1", "o2", "o4"] }) }
  assert.equal(l.view(0).attempts, 3)
  assert.deepEqual(l.out(), { done: true, coop: "lose" })
})

test("G17: setting and twist ids, twist at three lines, turns, CONTENT_HELD, six lines", async () => {
  const g = play("G17", 1)
  assert.deepEqual(g.keys(0), ["lines", "setting", "turn", "twist"])
  const setting = STORIES.find((s) => s.id === g.view(0).setting)
  assert.ok(setting)
  assert.equal(g.view(0).twist, null)
  assert.equal(await g.smv(0, { text: "Once upon a time" }), "NOT_YOUR_TURN")
  assert.equal(await g.smv(1, { text: "   " }), "BAD_MOVE")
  assert.equal(await g.smv(1, { text: "x".repeat(121) }), "BAD_MOVE")
  assert.equal(await g.smv(1, { text: "go to www.example.com" }), "CONTENT_HELD")
  for (let i = 0; i < 6; i++) {
    const seat = (i % 2 === 0 ? 1 : 0) as Seat
    if (i === 3) assert.ok((setting!.twists as readonly string[]).includes(g.view(0).twist))
    else if (i < 3) assert.equal(g.view(1).twist, null)
    await g.sok(seat, { text: `Line ${i + 1}` })
  }
  assert.equal(g.view(0).lines[0].seat, 1)
  assert.equal(await open(g.view(0).lines[0].text, 0), "Line 1")
  assert.ok(!has(g.s, "Line 1"), "the server holds the lines locked")
  assert.equal(play("G17", 1).mv(1, { text: "plain words" }), "BAD_MOVE", "the server takes a locked line only")
  assert.equal(g.view(0).lines.length, 6)
  assert.deepEqual(g.out(), { done: true, coop: "done" })
  assert.equal(await g.smv(1, { text: "more" }), "GAME_OVER")
})

test("G18: content table covers every city and clue", () => {
  const clueIds = CITY_CLUES.map((c) => c.id as string)
  assert.deepEqual(sorted(Object.keys(CITY_FACTS)), sorted(CITIES.map((c) => c.id)))
  for (const f of Object.values(CITY_FACTS)) {
    for (const k of [...f.yes, ...f.maybe]) assert.ok(clueIds.includes(k), k)
    assert.ok(f.yes.every((k) => !f.maybe.includes(k)))
  }
  assert.deepEqual(sorted(clueIds), sorted(["southern", "pacific", "snowy", "island", "desert", "afsa", "europe", "ocean", "asia", "olympics", "turkiye", "sea"]))
})

test("G18: exactly one destination fits both clues, over many seeds", () => {
  const cityIds = CITIES.map((c) => c.id as string)
  const pairs = new Set<string>()
  for (let seed = 1; seed <= 2000; seed++) {
    const p = buildSplitClue(rng(seed))
    const [a, b] = p.clues
    assert.notEqual(a, b)
    pairs.add([a, b].sort().join())
    assert.equal(new Set(p.destinations).size, p.destinations.length)
    assert.ok(p.destinations.every((c) => cityIds.includes(c)))
    const both = p.destinations.filter((c) => fits(c, a) && fits(c, b))
    assert.deepEqual(both, [p.answer], `seed ${seed}: ${JSON.stringify(p)}`)
    assert.ok(p.destinations.every((c) => !arguable(c, a) && !arguable(c, b)), `seed ${seed}: arguable city`)
    assert.ok(p.destinations.some((c) => fits(c, a) && !fits(c, b)), "a decoy that fits only clue a")
    assert.ok(p.destinations.some((c) => fits(c, b) && !fits(c, a)), "a decoy that fits only clue b")
  }
  assert.ok(pairs.size >= 15, `variety of clue pairs: ${pairs.size}`)
})

test("G18: per-seat clues, hidden lock, three puzzles, solved score", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const g = play("G18", 0, seed)
    const puzzles = g.s.puzzles as { clues: [string, string]; destinations: string[]; answer: string }[]
    assert.equal(puzzles.length, 3)
    assert.equal(new Set(puzzles.map((p) => [...p.clues].sort().join())).size, 3, "no clue pair repeats")
  }
  const g = play("G18", 0, 9)
  assert.deepEqual(g.keys(0), ["history", "i", "mine", "puzzle", "theirsLocked"])
  let solved = 0
  for (let i = 0; i < 3; i++) {
    const p = g.s.puzzles[i]
    const v0 = g.view(0), v1 = g.view(1)
    assert.equal(v0.i, i)
    assert.equal(v0.puzzle.clue, p.clues[0])
    assert.equal(v1.puzzle.clue, p.clues[1])
    assert.notEqual(v0.puzzle.clue, v1.puzzle.clue)
    assert.deepEqual(Object.keys(v0.puzzle).sort(), ["clue", "destinations"])
    assert.ok(!has(v0, `"${p.clues[1]}"`), "seat 0 never sees seat 1's clue")
    assert.ok(!has(v1, `"${p.clues[0]}"`), "seat 1 never sees seat 0's clue")
    assert.ok(!has(v0, p.answer) || p.destinations.includes(p.answer))
    assert.equal(g.mv(0, { pick: "atlantis" }), "BAD_MOVE")
    g.ok(0, { pick: p.answer })
    assert.equal(g.mv(0, { pick: p.answer }), "GAME_LOCKED")
    assert.equal(g.view(0).mine, p.answer)
    assert.equal(g.view(1).mine, null)
    assert.equal(g.view(1).theirsLocked, true)
    const other = i === 1 ? p.destinations.find((c: string) => c !== p.answer) : p.answer
    if (other === p.answer) solved++
    g.ok(1, { pick: other })
    assert.deepEqual(g.view(0).history[i], { picks: [p.answer, other], ok: other === p.answer })
    assert.equal(g.def.round!(g.s), i + 1)
  }
  assert.equal(g.view(0).puzzle, null)
  assert.deepEqual(g.out(), { done: true, coop: "done", score: solved })
  assert.equal(g.mv(0, { pick: "tokyo" }), "GAME_OVER")
})

test("views never include wrapper fields", () => {
  const wrapper = ["type", "gameId", "roundId", "version", "done", "seat", "outcome"]
  for (const id of Object.keys(REGISTRY)) {
    const g = play(id)
    for (const seat of [0, 1] as Seat[]) for (const k of wrapper) assert.ok(!(k in g.view(seat)), `${id} view has ${k}`)
    assert.deepEqual(g.out(), { done: false }, `${id} starts not done`)
  }
})
