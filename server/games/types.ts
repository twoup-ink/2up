import { checkMessage } from "../moderation.ts"
import { graphemes } from "../util.ts"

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
 * Free text inside a game (G13 words, G14 statements, G17 lines).
 * Links and wallet/crypto asks are held with CONTENT_HELD, as in chat; anything else invalid is BAD_MOVE.
 */
export function freeText(raw: unknown, min: number, max: number): { text: string } | { err: string } {
  if (typeof raw !== "string") return { err: E.BAD }
  const r = checkMessage(raw)
  if (!r.ok) return { err: r.reason === "link" || r.reason === "wallet" ? E.HELD : E.BAD }
  const text = r.text.replace(/\s+/g, " ")
  const n = graphemes(text)
  if (n < min || n > max) return { err: E.BAD }
  return { text }
}
