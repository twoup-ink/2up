import { dailyQuestionId } from "./catalog.ts"
import { config } from "./config.ts"
import { AppError } from "./conn.ts"
import { db } from "./db.ts"

/**
 * Today's question, answered by everyone. One answer per device per day, whether it was given on
 * the home page or inside a chat. Only the two totals are ever read back; who chose what is not.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS daily_answer (
  day INTEGER NOT NULL,
  device TEXT NOT NULL,
  choice TEXT NOT NULL,
  PRIMARY KEY (day, device)
);
`)

const DAY = 86_400_000
const today = (t = Date.now()) => Math.floor(t / DAY)

/** Counts an answer. A device's first answer of the day stands; later ones change nothing. */
export function recordDaily(did: string, choice: unknown, t = Date.now()) {
  if (choice !== "a" && choice !== "b") throw new AppError("BAD_REQUEST")
  db.prepare("INSERT OR IGNORE INTO daily_answer (day, device, choice) VALUES (?, ?, ?)").run(today(t), did, choice)
}

/** The question, this device's answer, and (only once it has answered) how everyone split. */
export function dailyView(did: string | null, t = Date.now()) {
  const day = today(t)
  const mine = did ? ((db.prepare("SELECT choice FROM daily_answer WHERE day = ? AND device = ?").get(day, did) as { choice: string } | undefined)?.choice ?? null) : null
  const base = { ok: true, questionId: dailyQuestionId(t), nextAt: (day + 1) * DAY, mine }
  if (!mine) return base
  const rows = db.prepare("SELECT choice, COUNT(*) AS n FROM daily_answer WHERE day = ? GROUP BY choice").all(day) as { choice: string; n: number }[]
  const a = rows.find((r) => r.choice === "a")?.n ?? 0
  const b = rows.find((r) => r.choice === "b")?.n ?? 0
  const total = a + b
  const share = total ? Math.round((a / total) * 100) : 50
  // The head count is shown only once it is large enough to say nothing about any one person.
  return { ...base, share: { a: share, b: 100 - share }, answers: total >= config.statsMinVisible ? total : null }
}

export function pruneDaily(t = Date.now()) {
  db.prepare("DELETE FROM daily_answer WHERE day < ?").run(today(t) - 7)
}
