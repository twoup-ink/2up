import { config } from "./config.ts"
import { checkMessage, graphemes } from "./filter.ts"

export { checkMessage, type CheckResult, type HeldReason } from "./filter.ts"

/** Per-seat burst memory. Messages arrive locked, so the server can only count them. */
export class SpamGuard {
  private recent: number[] = []

  check(at = Date.now()): boolean {
    const w = config.abuse.msgBurstWindowMs
    this.recent = this.recent.filter((t) => at - t < w)
    if (this.recent.length >= config.abuse.msgBurst) return false
    this.recent.push(at)
    return true
  }
}

/** Emoji-only clue for the Emoji clues game: 1 to 5 emoji, nothing else. */
const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u
export function emojiClue(s: unknown): string[] | null {
  if (typeof s !== "string") return null
  const parts = [...seg.segment(s.replace(/\s+/g, ""))].map((x) => x.segment)
  if (parts.length < 1 || parts.length > 5) return null
  if (!parts.every((p) => EMOJI.test(p))) return null
  return parts
}

/** Plain text field used inside games (lines, statements, words). */
export function cleanLine(s: unknown, max = 140): string | null {
  const r = checkMessage(s)
  if (!r.ok) return null
  if (graphemes(r.text) > max) return null
  return r.text.replace(/\s+/g, " ")
}
