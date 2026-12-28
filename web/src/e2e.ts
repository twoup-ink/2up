/* End-to-end encryption for chat messages, using the browser's own Web Crypto.

   Each browser makes a P-256 key pair for a chat and sends only the public half through the server.
   From their own private half and the partner's public half, both browsers work out the same secret;
   the server, which saw only the public halves, cannot. Every message is then locked with a key of
   its own (derived from that secret and a random salt) using AES-256-GCM.

   A box on the wire is base64( salt(16) | ciphertext | tag(16) ).
   A message key is base64( AES key(32) | nonce(12) ): handing one over, as a report does for the
   messages its sender ticks, opens that single message and nothing else. */

const enc = new TextEncoder()
const dec = new TextDecoder()
const b64 = (u: Uint8Array) => btoa(Array.from(u, (c) => String.fromCharCode(c)).join(""))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const

export interface MyKeys {
  /** Public half, base64: the only part that leaves this browser. */
  pub: string
  priv: CryptoKey
}

/** This tab's key pair for a chat. Kept for the tab's lifetime so a page reload stays in the same locked chat. */
export async function myKeys(roomId: string): Promise<MyKeys> {
  const slot = `app.e2e.${roomId}`
  try {
    const saved = JSON.parse(sessionStorage.getItem(slot) ?? "null") as { pub: string; jwk: JsonWebKey } | null
    if (saved) return { pub: saved.pub, priv: await crypto.subtle.importKey("jwk", saved.jwk, CURVE, false, ["deriveBits"]) }
  } catch {
    /* unreadable: make a new pair below */
  }
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])
  const pub = b64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)))
  try {
    sessionStorage.setItem(slot, JSON.stringify({ pub, jwk: await crypto.subtle.exportKey("jwk", pair.privateKey) }))
  } catch {
    /* private mode with storage off: the pair still works until the page reloads */
  }
  return { pub, priv: pair.privateKey }
}

/** A key pair that is never saved: the home page's "what the server sees" demo makes two of these. */
export async function freshKeys(): Promise<MyKeys> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"])
  return { pub: b64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), priv: pair.privateKey }
}

export const forgetKeys = (roomId: string) => sessionStorage.removeItem(`app.e2e.${roomId}`)

export interface Shared {
  secret: CryptoKey
  /** Six digits both people can compare. If they match, nobody sits in the middle. */
  code: string
}

export async function shared(mine: MyKeys, partnerPub: string): Promise<Shared> {
  const theirs = await crypto.subtle.importKey("raw", unb64(partnerPub), CURVE, false, [])
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.priv, 256)
  const secret = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveBits"])
  const print = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode([mine.pub, partnerPub].sort().join("|"))))
  const n = (((print[0] << 16) | (print[1] << 8) | print[2]) % 1_000_000).toString().padStart(6, "0")
  return { secret, code: `${n.slice(0, 3)} ${n.slice(3)}` }
}

async function messageKey(secret: CryptoKey, salt: BufferSource) {
  const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("2up chat message") }, secret, 352))
  return { raw, key: await crypto.subtle.importKey("raw", raw.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]), iv: raw.slice(32) }
}

/** Locks one message. Returns the box to send and that message's own key, kept in this tab in case it is reported. */
export async function lock(secret: CryptoKey, text: string): Promise<{ box: string; key: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const k = await messageKey(secret, salt)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: k.iv }, k.key, enc.encode(text)))
  const box = new Uint8Array(16 + ct.length)
  box.set(salt)
  box.set(ct, 16)
  return { box: b64(box), key: b64(k.raw) }
}

/** Opens a box from the partner. Null when it was locked for a different key (for example, sent while a tab was being reopened). */
export async function unlock(secret: CryptoKey, box: string): Promise<{ text: string; key: string } | null> {
  try {
    const b = unb64(box)
    const k = await messageKey(secret, b.slice(0, 16))
    const text = dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: k.iv }, k.key, b.slice(16)))
    return { text, key: b64(k.raw) }
  } catch {
    return null
  }
}

/** A tag for one word in the "same word" game. Both browsers get the same tag for the same word, so the
    server can tell a match or a repeat by comparing tags; without the shared secret a tag says nothing about the word. */
export async function wordTag(secret: CryptoKey, word: string): Promise<string> {
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("2up same word"), info: enc.encode(word) }, secret, 128)
  return b64(new Uint8Array(bits))
}
