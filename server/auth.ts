import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto"

import { config, type Region } from "./config.ts"
import { deviceRow, ensureDevice, kvGet, kvSet } from "./db.ts"
import { safeDecode } from "./net.ts"
import { hmac, id, sign, verify } from "./util.ts"

export interface Session {
  sid: string
  /** Device id: a keyed hash of the browser key, so the raw key is never stored. */
  did: string
  /** Country shown to partners only when the person opted in. */
  cty: string | null
  /** UI language base code, used to tell whether two people share a language. */
  lang: string
  exp: number
}

export interface Ticket {
  sid: string
  did: string
  purpose: "search" | "room"
  region: Region
  roomId?: string
  cty: string | null
  lang: string
  exp: number
}

export const BK_RE = /^[A-Za-z0-9_-]{22,64}$/
export const SESSION_COOKIE = "twoup_s"
const AGE_COOKIE = "twoup_a"

export const deviceFromBk = (bk: string) => hmac(`bk|${bk}`).slice(0, 32)

export function issueSession(did: string, cty: string | null, lang: string): { token: string; session: Session } {
  ensureDevice(did)
  const session: Session = { sid: id(), did, cty, lang, exp: Date.now() + config.timing.sessionTtlMs }
  return { token: sign(session), session }
}

export const readSession = (token: string | undefined | null) => verify<Session>(token)

export function issueTicket(s: Session, purpose: Ticket["purpose"], region: Region, roomId?: string): string {
  const t: Ticket = { sid: s.sid, did: s.did, purpose, region, roomId, cty: s.cty ?? null, lang: s.lang ?? "en", exp: Date.now() + config.timing.ticketTtlMs }
  return sign(t)
}

export const readTicket = (token: string | undefined | null) => verify<Ticket>(token)

export function deviceState(did: string): "ok" | "RESTRICTED" | "FLAGGED" {
  const row = deviceRow(did)
  const t = Date.now()
  if (row && row.restricted_until > t) return "RESTRICTED"
  if (row && row.flagged_until > t) return "FLAGGED"
  return "ok"
}

/* ── cookies ─────────────────────────────────────────────────── */

export function cookies(h: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (h ?? "").split(";")) {
    const i = part.indexOf("=")
    const v = i > 0 ? safeDecode(part.slice(i + 1).trim()) : null
    if (v !== null) out[part.slice(0, i).trim()] = v
  }
  return out
}

function cookie(name: string, value: string, maxAgeS: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeS}; HttpOnly; SameSite=Lax${config.secureCookies ? "; Secure" : ""}`
}

export const sessionCookie = (token: string) => cookie(SESSION_COOKIE, token, Math.floor(config.timing.sessionTtlMs / 1000))

/** Remembers that this browser already confirmed it is 18+, so the gate does not ask again. */
export const ageCookie = () => cookie(AGE_COOKIE, sign({ age: true, exp: Date.now() + 365 * 86_400_000 }), 365 * 86_400)

export function ageCached(jar: Record<string, string>): boolean {
  return Boolean(verify<{ age: boolean }>(jar[AGE_COOKIE])?.age)
}

/* ── Holder proofs: signed by the community side, checked by the chat side ── */
interface KeyPair { priv: string; pub: string }
function keys(): KeyPair {
  let k = kvGet<KeyPair | null>("proof.keys", null)
  if (!k) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519")
    k = {
      priv: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
      pub: publicKey.export({ format: "pem", type: "spki" }).toString(),
    }
    kvSet("proof.keys", k)
  }
  return k
}

export function proofPubJwk(): object {
  return createPublicKey(keys().pub).export({ format: "jwk" })
}

/** A short-lived proof that says only "holder: yes". It never carries the wallet address. */
export function issueHolderProof(ttlMs = 12 * 3600_000): string {
  const body = Buffer.from(JSON.stringify({ holder: true, n: id(8), exp: Date.now() + ttlMs })).toString("base64url")
  const sig = edSign(null, Buffer.from(body), createPrivateKey(keys().priv)).toString("base64url")
  return `${body}.${sig}`
}

export function checkHolderProof(proof: unknown): boolean {
  if (typeof proof !== "string") return false
  const [body, sig] = proof.split(".")
  if (!body || !sig) return false
  try {
    const ok = edVerify(null, Buffer.from(body), createPublicKey(keys().pub), Buffer.from(sig, "base64url"))
    if (!ok) return false
    const p = JSON.parse(Buffer.from(body, "base64url").toString())
    return p.holder === true && typeof p.exp === "number" && p.exp > Date.now()
  } catch {
    return false
  }
}
