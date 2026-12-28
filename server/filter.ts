/* The message rules, as plain code with no server parts in it: the browser runs the very same file.
   Chat messages are end-to-end encrypted, so they are checked in the sender's browser before they are
   locked, and again in the reader's browser after they are opened. The server never sees the words. */

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" })
export function graphemes(s: string): number {
  let n = 0
  for (const _ of seg.segment(s)) n++
  return n
}

/** Why a message was held back. The sender sees a reason; the partner never sees the message. */
export type HeldReason = "link" | "wallet" | "spam" | "control" | "too_long" | "empty"

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤⁦-⁩﻿]/

const TLD = "com|net|org|io|co|xyz|me|app|gg|ly|link|site|online|info|biz|ru|cn|tk|ml|lat|cloud|dev|to|tv|fun|club|shop|store|live|top|vip|cc|in|id|uk|us|de|fr|br"
const LINK = new RegExp(
  [
    String.raw`\b(?:https?|ftp)\s*:\s*\/\/`,
    String.raw`\bwww\s*\.\s*[a-z0-9-]`,
    String.raw`\b[a-z0-9-]{2,}\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*(?:${TLD})\b(?:\/\S*)?`,
    String.raw`\b(?:t\.me|wa\.me|bit\.ly|discord\.gg)\b`,
  ].join("|"),
  "i",
)

const WALLET = [
  /\b0x[a-f0-9]{40}\b/i,
  /\b(?:bc1|[13])[a-km-zA-HJ-NP-Z1-9]{25,39}\b/,
  /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/,
  /\b[1-9A-HJ-NP-Za-km-z]{43,44}\b/,
]

/** Asking for someone's wallet keys. Talk about money or crypto in general is allowed. */
const KEY_ASK = /\b(?:seed\s*phrase|recovery\s*phrase|secret\s*phrase|private\s*key)\b/i

const CONTACT =
  /(?:\+?\d[\d\s().-]{7,}\d)|(?:[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(?:(?:^|\s)@[a-z0-9_.]{3,})|\b(?:insta(?:gram)?|ig|snap(?:chat)?|discord|telegram|whats\s*app|wa|kik|line\s*id|wechat|tiktok|facebook|fb)\b/i

export interface CheckResult {
  ok: boolean
  reason?: HeldReason
  /** The sender shared something that looks like a contact detail. Allowed, with a gentle notice. */
  contact?: boolean
  text: string
}

export function checkMessage(raw: unknown, maxGraphemes = 1000): CheckResult {
  if (typeof raw !== "string") return { ok: false, reason: "empty", text: "" }
  const text = raw.replace(/\r\n?/g, "\n").trim()
  if (!text) return { ok: false, reason: "empty", text }
  if (CONTROL.test(text)) return { ok: false, reason: "control", text }
  if (graphemes(text) > maxGraphemes) return { ok: false, reason: "too_long", text }
  if (LINK.test(text)) return { ok: false, reason: "link", text }
  if (WALLET.some((r) => r.test(text)) || KEY_ASK.test(text)) return { ok: false, reason: "wallet", text }
  return { ok: true, text, contact: CONTACT.test(text) }
}

/** The same line three times in a row is spam. Kept by the sender's browser, which is the only place that can compare the words. */
export class RepeatGuard {
  private recent: { text: string; at: number }[] = []
  check(text: string, at = Date.now()): boolean {
    this.recent = this.recent.filter((m) => at - m.at < 60_000)
    const norm = text.toLowerCase().replace(/\s+/g, " ")
    if (this.recent.slice(-3).filter((m) => m.text === norm).length >= 2) return false
    this.recent.push({ text: norm, at })
    return true
  }
}

/* ── text typed inside games ───────────────────────────────────────
   Like chat, it is locked in the sender's browser, so these checks also run there (before locking)
   and again in the reader's browser (after opening). The server only sees the locked bytes. */

const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u
export function emojiClue(s: unknown): string[] | null {
  if (typeof s !== "string") return null
  const parts = [...seg.segment(s.replace(/\s+/g, ""))].map((x) => x.segment)
  if (parts.length < 1 || parts.length > 5) return null
  if (!parts.every((p) => EMOJI.test(p))) return null
  return parts
}

/** A word, statement or story line typed in a game: chat's rules, on one line, within the game's length. */
export function gameText(raw: unknown, min: number, max: number): { text: string } | { err: "CONTENT_HELD" | "BAD_MOVE" } {
  if (typeof raw !== "string") return { err: "BAD_MOVE" }
  const r = checkMessage(raw)
  if (!r.ok) return { err: r.reason === "link" || r.reason === "wallet" ? "CONTENT_HELD" : "BAD_MOVE" }
  const text = r.text.replace(/\s+/g, " ")
  const n = graphemes(text)
  if (n < min || n > max) return { err: "BAD_MOVE" }
  return { text }
}
