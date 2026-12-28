/* End-to-end encryption for the words typed inside games.

   Four games take typed text: the emoji clue (G10), the same word (G13), the three statements (G14)
   and the story lines (G17). Each piece is locked here with the chat's shared secret before it is
   sent, and opened here when a game view arrives, so the server stores and passes on only locked
   boxes. Everything else in a game (squares, picks, numbers) is a move the server has to check and
   stays as it is. */

import { useEffect, useReducer } from "react"

import { checkMessage, emojiClue, gameText } from "../../server/filter.ts"
import type { Game } from "./api.ts"
import { lock, unlock, wordTag } from "./e2e.ts"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type V = Record<string, any>

export const TEXT_GAMES = ["G10", "G13", "G14", "G17"]

/** Words this tab has already opened (or locked itself), by box. */
const opened = new Map<string, string>()
const PENDING = "· · ·"
const HIDDEN = "[hidden]"

/** Applies f to every locked text in a game view. This is the one place that knows where each game keeps its words. */
function mapText(type: string, v: V, f: (box: string) => string): V {
  const each = (a: unknown) => (Array.isArray(a) ? a.map((x) => (typeof x === "string" ? f(x) : x)) : a)
  switch (type) {
    case "G10":
      return { ...v, clue: typeof v.clue === "string" ? f(v.clue) : v.clue, last: v.last ? { ...v.last, clue: f(v.last.clue) } : v.last }
    case "G13":
      return { ...v, mine: typeof v.mine === "string" ? f(v.mine) : v.mine, trail: (v.trail ?? []).map(each) }
    case "G14":
      return { ...v, statements: each(v.statements), log: (v.log ?? []).map((l: V) => ({ ...l, statements: each(l.statements) })) }
    case "G17":
      return { ...v, lines: (v.lines ?? []).map((l: V) => ({ ...l, text: f(l.text) })) }
    default:
      return v
  }
}

/** What the partner typed must pass the same rules the sender's browser applied; otherwise it is not shown. */
function allowed(type: string, text: string): string {
  if (type === "G10") return emojiClue(text) ? text : HIDDEN
  return checkMessage(text).ok ? text : HIDDEN
}

/** The game with its locked words opened. Words still being opened show as dots for a moment. */
export function useOpened(game: Game, secret: CryptoKey | null): Game {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const text = TEXT_GAMES.includes(game.type)
  useEffect(() => {
    if (!text || !secret) return
    const need = new Set<string>()
    mapText(game.type, game.view, (box) => (opened.has(box) || need.add(box), box))
    if (!need.size) return
    let live = true
    void Promise.all(
      [...need].map(async (box) => {
        const r = await unlock(secret, box)
        opened.set(box, r ? allowed(game.type, r.text) : HIDDEN)
      }),
    ).then(() => live && redraw())
    return () => {
      live = false
    }
  }, [game.type, game.view, secret, text])
  return text ? { ...game, view: mapText(game.type, game.view, (box) => opened.get(box) ?? PENDING) } : game
}

const bytes = (s: string) => new TextEncoder().encode(s).length

/** Checks and locks the typed parts of a move. Returns the move to send, or the reason it cannot be sent. */
export async function sealMove(type: string, move: unknown, secret: CryptoKey): Promise<{ move: unknown } | { code: string }> {
  const m = (move && typeof move === "object" ? move : {}) as V
  const put = async (text: string) => {
    const l = await lock(secret, text)
    opened.set(l.box, text)
    return l.box
  }
  if (type === "G10" && m.type === "clue") {
    const c = emojiClue(m.text)
    if (!c || bytes(c.join("")) > 160) return { code: "EMOJI_ONLY" }
    return { move: { ...m, text: await put(c.join("")) } }
  }
  if (type === "G13" && "word" in m) {
    const t = gameText(m.word, 1, 30)
    if ("err" in t) return { code: t.err }
    if (/\s/.test(t.text)) return { code: "BAD_MOVE" }
    // Lower-cased here so "Apple" and "apple" count as the same word for both people.
    const w = t.text.normalize("NFKC").toLocaleLowerCase()
    return { move: { word: await put(w), tag: await wordTag(secret, w) } }
  }
  if (type === "G14" && m.type === "write") {
    if (!Array.isArray(m.statements)) return { code: "BAD_MOVE" }
    const out: string[] = []
    for (const x of m.statements) {
      const t = gameText(x, 3, 80)
      if ("err" in t) return { code: t.err }
      out.push(await put(t.text))
    }
    return { move: { ...m, statements: out } }
  }
  if (type === "G17" && "text" in m) {
    const t = gameText(m.text, 1, 120)
    if ("err" in t) return { code: t.err }
    return { move: { ...m, text: await put(t.text) } }
  }
  return { move }
}
