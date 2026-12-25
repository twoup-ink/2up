import { createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import { config } from "./config.ts"

export function id(bytes = 12): string {
  return randomBytes(bytes).toString("base64url")
}

export function hmac(data: string, key = config.secret): string {
  return createHmac("sha256", key).update(data).digest("base64url")
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Signs a JSON payload: base64url(json).mac */
export function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${body}.${hmac(body)}`
}

export function verify<T>(token: string | undefined | null): T | null {
  if (!token || typeof token !== "string") return null
  const dot = token.lastIndexOf(".")
  if (dot < 1) return null
  const body = token.slice(0, dot)
  if (!safeEqual(token.slice(dot + 1), hmac(body))) return null
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"))
    if (typeof p?.exp === "number" && p.exp < Date.now()) return null
    return p as T
  } catch {
    return null
  }
}

/** Small seedable RNG so games can be replayed in tests. */
export function rng(seed = randomBytes(4).readUInt32LE()): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length)]
}

export function shuffle<T>(r: () => number, arr: readonly T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" })
export function graphemes(s: string): number {
  let n = 0
  for (const _ of seg.segment(s)) n++
  return n
}

/** Human-friendly case / reference number, e.g. K7Q-4M2-XR9 */
export function caseNumber(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  const b = randomBytes(9)
  let s = ""
  for (let i = 0; i < 9; i++) {
    s += abc[b[i] % abc.length]
    if (i === 2 || i === 5) s += "-"
  }
  return s
}

export function now(): number {
  return Date.now()
}

/** Opens one locked chat message with the key its reader handed over in a report. A box is salt(16) | ciphertext | tag(16);
    the key is that one message's AES-256 key and nonce (44 bytes), which opens nothing else. Null when it does not fit. */
export function openBox(box: string, key: string): string | null {
  try {
    const b = Buffer.from(box, "base64")
    const k = Buffer.from(key, "base64")
    if (k.length !== 44 || b.length < 33) return null
    const d = createDecipheriv("aes-256-gcm", k.subarray(0, 32), k.subarray(32))
    d.setAuthTag(b.subarray(b.length - 16))
    return Buffer.concat([d.update(b.subarray(16, b.length - 16)), d.final()]).toString("utf8")
  } catch {
    return null
  }
}
