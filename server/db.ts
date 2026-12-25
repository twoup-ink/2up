import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { config } from "./config.ts"

/**
 * Only what must outlive a chat is stored: device restrictions, blocks, reports (with the
 * messages the reporter chose), meet-again passes, ratings, contact messages and the
 * community data. Chat messages themselves are never written here.
 */
mkdirSync(config.dataDir, { recursive: true })
export const db = new DatabaseSync(process.env.DB_FILE ?? join(config.dataDir, "app.db"))

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS device (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  restricted_until INTEGER NOT NULL DEFAULT 0,
  flagged_until INTEGER NOT NULL DEFAULT 0,
  reports_against INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS block (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);

CREATE TABLE IF NOT EXISTS report (
  case_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  reporter TEXT NOT NULL,
  reported TEXT NOT NULL,
  category TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  messages TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open',
  outcome TEXT NOT NULL DEFAULT '',
  appeal TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS return_pass (
  id TEXT PRIMARY KEY,
  dev_a TEXT NOT NULL,
  dev_b TEXT NOT NULL,
  key_a TEXT NOT NULL,
  key_b TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS return_invite (
  id TEXT PRIMARY KEY,
  pass_id TEXT NOT NULL,
  from_seat INTEGER NOT NULL,
  window TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  room_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rating (
  room_id TEXT NOT NULL,
  device TEXT NOT NULL,
  value INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, device)
);

CREATE TABLE IF NOT EXISTS contact_message (
  ref TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  message TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pass_on (
  prompt_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS poll (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  open INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  closes_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS poll_vote (
  poll_id TEXT NOT NULL,
  voter TEXT NOT NULL,
  option INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (poll_id, voter)
);

CREATE TABLE IF NOT EXISTS treasury_statement (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tx TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS launch_submission (
  tx TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  checks TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
`)

export function kvGet<T>(k: string, fallback: T): T {
  const row = db.prepare("SELECT v FROM kv WHERE k = ?").get(k) as { v: string } | undefined
  if (!row) return fallback
  try {
    return JSON.parse(row.v) as T
  } catch {
    return fallback
  }
}

export function kvSet(k: string, v: unknown): void {
  db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, JSON.stringify(v))
}

export function ensureDevice(deviceId: string): void {
  db.prepare("INSERT OR IGNORE INTO device (id, created_at) VALUES (?, ?)").run(deviceId, Date.now())
}

export function deviceRow(deviceId: string): { restricted_until: number; flagged_until: number; reports_against: number } | undefined {
  return db.prepare("SELECT restricted_until, flagged_until, reports_against FROM device WHERE id = ?").get(deviceId) as never
}

export function isBlocked(a: string, b: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM block WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)").get(a, b, b, a))
}

export function addBlock(a: string, b: string): void {
  db.prepare("INSERT OR IGNORE INTO block (a, b, created_at) VALUES (?, ?, ?)").run(a, b, Date.now())
}
