/**
 * Ids the client turns into text. The words themselves live in the client's language packs;
 * the server only needs the ids to validate input and to pick prompts.
 */

export const TOPICS = [
  { id: "music", items: ["pop", "hiphop", "rock", "electronic"] },
  { id: "screen", items: ["anime", "movies", "kdrama", "gaming", "videos"] },
  { id: "sport", items: ["football", "basketball", "fitness", "esports"] },
  { id: "mind", items: ["books", "science", "philosophy", "languages"] },
  { id: "life", items: ["travel", "food", "pets", "fashion"] },
  { id: "create", items: ["art", "photo", "writing", "musicmaking", "diy"] },
].map((g) => ({ id: g.id, items: g.items.map((id) => ({ id })) }))

/** Languages for practice matching. */
export const LANGS = ["en", "ar", "zh", "vi", "ja", "es", "pt", "id", "tr", "ko", "hi", "fr", "de", "it", "ru", "th", "tl", "ms", "nl", "pl"] as const

/** Daily either-or opener; options are "a" and "b". */
export const DAILY = ["dq1", "dq2", "dq3", "dq4", "dq5", "dq6", "dq7"]

/** Prompts a finished pair can pass on to the next pair. */
export const PASS_PROMPTS = ["pp1", "pp2", "pp3", "pp4", "pp5", "pp6", "pp7", "pp8", "pp9"]

/** Avatar colours the client maps to partner pictures. */
export const COLORS = ["mint", "sun", "coral", "sky", "bubblegum"] as const

export const REPORT_CATEGORIES = ["abuse", "hate", "threat", "minor", "exploitation", "scam", "spam", "other"]

export const CONTACT_TYPES = ["feedback", "bug", "abuse", "takedown"]

export function dailyQuestionId(t = Date.now()): string {
  return DAILY[Math.floor(t / 86_400_000) % DAILY.length]
}
