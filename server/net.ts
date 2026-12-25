import type { IncomingMessage } from "node:http"

import { config } from "./config.ts"
import { AppError } from "./conn.ts"

const peer = (req: IncomingMessage) => (req.socket.remoteAddress ?? "?").replace(/^::ffff:/, "")

/** True when the request reached us through our own reverse proxy on this machine. */
export function viaProxy(req: IncomingMessage): boolean {
  const a = peer(req)
  return a === "127.0.0.1" || a === "::1"
}

const header = (req: IncomingMessage, name: string) => {
  const v = req.headers[name]
  return (Array.isArray(v) ? v[0] : v)?.trim() || ""
}

/**
 * The visitor's address. A forwarded header is believed only when the request comes from the
 * local proxy, and only the one header that proxy is set up to write (IP_HEADER); anything a
 * visitor could send straight to the engine is ignored.
 */
export function clientIp(req: IncomingMessage): string {
  if (!viaProxy(req)) return peer(req)
  const v = header(req, config.ipHeader)
  // In a forwarded list the last entry is the one our proxy added; earlier ones are the visitor's claim.
  return v.split(",").pop()?.trim() || peer(req)
}

/** Two-letter country from the proxy (Cloudflare's cf-ipcountry, or x-country set by our own proxy). */
export function country(req: IncomingMessage): string | null {
  if (!viaProxy(req)) return null
  const c = (header(req, "cf-ipcountry") || header(req, "x-country")).toUpperCase()
  return /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : null
}

const buckets = new Map<string, { n: number; reset: number }>()

/** Allows `max` calls per window for one key, then answers RATE_LIMITED until the window ends. */
export function limit(key: string, max: number, windowMs: number) {
  const t = Date.now()
  const b = buckets.get(key)
  if (!b || b.reset < t) return void buckets.set(key, { n: 1, reset: t + windowMs })
  if (++b.n > max) throw new AppError("RATE_LIMITED", { retryAfter: b.reset }, 429)
}

setInterval(() => {
  const t = Date.now()
  for (const [k, b] of buckets) if (b.reset < t) buckets.delete(k)
}, 60_000).unref()

/** Cookie and path values come from the visitor: a broken escape must never throw. */
export function safeDecode(s: string): string | null {
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}
