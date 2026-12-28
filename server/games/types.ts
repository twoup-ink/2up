export type Seat = 0 | 1
export type Rng = () => number

/** Shape the client's result banner reads (`game.outcome`). */
export interface Outcome {
  done: boolean
  /** Competitive games: the winning seat, or null for a draw. */
  winner?: Seat | null
  /** Cooperative games. */
  coop?: "win" | "lose" | "done"
  /** Shown as "Done! · <score>" when coop === "done". */
  score?: number
}

export type GameGroup = "board" | "hidden" | "conversation" | "original"

export interface GameDef<S> {
  id: string
  group: GameGroup
  /** Needs both players to share a language (words, lines, statements). */
  language?: boolean
  init(r: Rng, first: Seat): S
  /** Returns an error code, or null when the move was applied. */
  move(s: S, seat: Seat, m: unknown, r: Rng): string | null
  /** The per-viewer `game.view`. Hidden choices of the other seat never leave the server early. */
  view(s: S, seat: Seat): Record<string, unknown>
  turn(s: S): Seat | "both" | null
  outcome(s: S): Outcome
  /** Current round index for games with rounds; the room uses it as `roundId`. */
  round?(s: S): number | string
}

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0)

export function obj(m: unknown): Record<string, unknown> {
  return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : {}
}

export function int(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null
}

/** Winner by higher count; equal counts are a draw. */
export function byHigher(a: number, b: number): Seat | null {
  return a === b ? null : a > b ? 0 : 1
}

export const E = {
  OVER: "GAME_OVER",
  TURN: "NOT_YOUR_TURN",
  LOCKED: "GAME_LOCKED",
  READY: "NOT_READY",
  BAD: "BAD_MOVE",
  HELD: "CONTENT_HELD",
} as const

/**
 * Text typed inside a game (G10 clue, G13 words, G14 statements, G17 lines) arrives locked by the
 * sender's browser, the same way a chat message does: base64( salt(16) | ciphertext | tag(16) ).
 * The server cannot read it, so it checks only that it is a box and how many bytes the words take;
 * the wording rules (links, wallets, length in characters) run in both browsers, from server/filter.ts.
 */
const BOX = /^[A-Za-z0-9+/]+={0,2}$/
export function sealed(raw: unknown, minBytes: number, maxBytes: number): string | null {
  if (typeof raw !== "string" || raw.length > 4096 || raw.length % 4 !== 0 || !BOX.test(raw)) return null
  const bytes = Buffer.from(raw, "base64").length - 32
  return bytes >= minBytes && bytes <= maxBytes ? raw : null
}
