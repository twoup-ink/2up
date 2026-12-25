/** Words for ids. Content comes straight from the server's data file, so both sides always agree. */
import { CITIES, CITY_CLUES, DAILY, DESTINATIONS, EITHER_OR, GAMES, ITEMS, LANGS, PACK_ITEMS, PASS_PROMPTS, SCENES, STATEMENTS, STORIES, TOPICS, TWISTS } from "../../server/content.ts"

import type { ApiError } from "./api.ts"

export { CITIES, CITY_CLUES, DAILY, DESTINATIONS, EITHER_OR, GAMES, ITEMS, LANGS, PACK_ITEMS, PASS_PROMPTS, SCENES, STATEMENTS, STORIES, TOPICS, TWISTS }

const flat: Record<string, string> = {}
for (const list of [CITIES, CITY_CLUES, DESTINATIONS, ITEMS, PACK_ITEMS, PASS_PROMPTS, SCENES, STATEMENTS, STORIES, TWISTS] as readonly (readonly { id: string; en: string }[])[])
  for (const x of list) flat[x.id] = x.en
for (const g of TOPICS) for (const it of g.items) flat[it.id] = it.en
for (const q of EITHER_OR) {
  flat[q.id] = q.en.q
  flat[q.options[0]] = q.en.a
  flat[q.options[1]] = q.en.b
}
for (const g of GAMES) flat[g.id] = g.en

/** Text for a content id, or the id itself when unknown. */
export const t = (id: string | null | undefined) => (id ? (flat[id] ?? id) : "")

export const icon = (id: string) => [...PACK_ITEMS, ...DESTINATIONS].find((x) => x.id === id)?.icon ?? ""

export const daily = (id: string | null | undefined) => (DAILY.find((d) => d.id === id) ?? DAILY[0]).en

export const TOPIC_GROUPS: Record<string, string> = { music: "Music", screen: "Screen", sport: "Sport", mind: "Mind", life: "Life", create: "Create" }

export const REGIONS: [string, string][] = [
  ["global", "Anywhere"],
  ["africa", "Africa"],
  ["asia", "Asia"],
  ["europe", "Europe"],
  ["north-america", "North America"],
  ["south-america", "South America"],
  ["oceania", "Oceania"],
]
export const regionName = (r: string) => REGIONS.find((x) => x[0] === r)?.[1] ?? r

export const INTENTS: [("talk" | "play" | "practice"), string, string][] = [
  ["talk", "Talk", "An open conversation"],
  ["play", "Play", "Start with a game"],
  ["practice", "Practice", "Swap languages"],
]

const langNames = new Intl.DisplayNames(["en"], { type: "language" })
export const langName = (c: string) => {
  try {
    return langNames.of(c) ?? c
  } catch {
    return c
  }
}
export const PRACTICE_LANGS = LANGS as readonly string[]

const regionNames = new Intl.DisplayNames(["en"], { type: "region" })
export const countryName = (cc: string) => {
  try {
    return regionNames.of(cc) ?? cc
  } catch {
    return cc
  }
}

const ERR: Record<string, string> = {
  generic: "Something went wrong. Please try again.",
  RATE_LIMITED: "Too many tries. Wait a moment and try again.",
  RESTRICTED: "This device can't start chats right now.",
  FLAGGED: "Too many quick exits. New chats open again in a few minutes.",
  BOT_CHECK_FAILED: "The human check didn't pass. Try again.",
  AGE_CHECK_REQUIRED: "Confirm you're 18 or older to continue.",
  MARKET_CLOSED: "Chat isn't open in your region yet.",
  SESSION_EXPIRED: "Your session ended. Start again to continue.",
  ALREADY_IN_ROOM: "You already have a chat open.",
  GAME_LANGUAGE: "This game needs a shared language.",
  GAME_ACTIVE: "Finish or end the current game first.",
  FEATURE_DISABLED: "This isn't available right now.",
  BAD_TIME: "Pick a time between 15 minutes and 2 days from now.",
  BAD_LANGUAGES: "Pick two different languages for practice.",
  NOT_READY: "Not available for this chat yet.",
  BUSY: "Your contact is in another chat right now.",
  UNAVAILABLE: "This invitation isn't available any more.",
  ROOM_CLOSED: "This chat has ended.",
  TRANSLATE_QUOTA: "Translation is busy. Try again later.",
  TRANSLATE_FAILED: "Couldn't translate that message.",
  TRANSLATE_OFF: "Turn on Translate in this chat first.",
  offline: "You're offline. Check your connection.",
  timeout: "The server took too long. Try again.",
}
export const errText = (codeOrErr: unknown): string => {
  const code = typeof codeOrErr === "string" ? codeOrErr : ((codeOrErr as ApiError)?.code ?? "generic")
  return ERR[code] ?? ERR.generic
}

export const MOVE_ERR: Record<string, string> = {
  NOT_YOUR_TURN: "Wait for your turn.",
  EMOJI_ONLY: "Use 1 to 5 emoji and nothing else.",
  REPEAT_WORD: "Already used. Try another word.",
  REPEAT_GUESS: "Already guessed. Try another.",
  CONTENT_HELD: "Links and wallet addresses can't be sent.",
  FULL_COLUMN: "That column is full.",
  GAME_LOCKED: "Already locked in.",
  NOT_READY: "Waiting for your partner.",
  BAD_MOVE: "That move isn't allowed.",
  GAME_OVER: "This game is over.",
}

export const HELD: Record<string, string> = {
  link: "Not sent: links aren't allowed.",
  wallet: "Not sent: wallet addresses and wallet keys aren't allowed.",
  spam: "Not sent: that looks like spam. Slow down a little.",
  control: "Not sent: the message has hidden characters.",
  too_long: "Not sent: that's over the length limit.",
}

export const REPORT_CATS: [string, string][] = [
  ["abuse", "Harassment or abuse"],
  ["hate", "Hate"],
  ["threat", "Threats or violence"],
  ["minor", "May be under 18"],
  ["exploitation", "Sexual exploitation"],
  ["scam", "Scam or fraud"],
  ["spam", "Spam or ads"],
  ["other", "Something else"],
]
export const reportCat = (c: string) => REPORT_CATS.find((x) => x[0] === c)?.[1] ?? c

export const fmtDate = (v: number | string) => new Date(v).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
export const fmtTime = (v: number | string) => new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
