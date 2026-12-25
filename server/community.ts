import { Contract, getAddress, isAddress, JsonRpcProvider, verifyMessage } from "ethers"

import { issueHolderProof } from "./auth.ts"
import { config } from "./config.ts"
import { AppError } from "./conn.ts"
import { db, kvGet, kvSet } from "./db.ts"
import { id } from "./util.ts"

/**
 * The community side: the official token record, on-chain launch checks anyone can run,
 * holder sign-in that hands the chat app only "holder: yes", polls and treasury notes.
 */

export interface TokenRecord {
  status: "disabled" | "test" | "pending_verification" | "live" | "paused"
  symbol: string
  address: string | null
  launchTx: string | null
  treasury: string | null
}

const STATUSES = ["disabled", "test", "pending_verification", "live", "paused"]

export function tokenRecord(): TokenRecord {
  const t = kvGet<TokenRecord>("token", { status: "disabled", symbol: process.env.TOKEN_SYMBOL ?? "2UP", address: null, launchTx: null, treasury: null })
  if (!STATUSES.includes(t.status)) t.status = "disabled"
  return t
}

export function setToken(patch: Partial<TokenRecord>) {
  const t = { ...tokenRecord(), ...patch }
  if (!STATUSES.includes(t.status)) throw new AppError("BAD_REQUEST")
  if (t.address) t.address = getAddress(t.address)
  kvSet("token", t)
  return t
}

/** The address is only public once the launch is verified (or paused after that). */
const publicAddress = (t: TokenRecord) => (t.status === "live" || t.status === "paused" || t.status === "test" ? t.address : null)

export function tokenPublic() {
  const t = tokenRecord()
  return {
    ok: true,
    status: t.status,
    symbol: t.symbol,
    address: publicAddress(t),
    chainId: config.chainId,
    chainName: config.chainName,
    rpcUrl: config.rpcUrl,
    explorer: config.explorer,
    launchpad: config.launchpadFactory ? { name: config.launchpadName || "the launchpad", factory: getAddress(config.launchpadFactory) } : null,
    launchTx: t.status === "live" || t.status === "paused" ? t.launchTx : null,
    treasury: t.treasury,
  }
}

export const officialAddress = () => publicAddress(tokenRecord())

let provider: JsonRpcProvider | null = null
function rpc() {
  provider ??= new JsonRpcProvider(config.rpcUrl, config.chainId, { staticNetwork: true })
  return provider
}

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
const ZERO_TOPIC = "0x" + "0".repeat(64)
const ERC20 = ["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]

/** The latest block, shared by every visitor for 30 seconds so page loads never hit the RPC one by one. */
let chainCache: { at: number; value: Promise<{ ok: boolean; block: number }> } | null = null
export function chainStatus() {
  const now = Date.now()
  if (!chainCache || now - chainCache.at > 30_000) {
    const value = rpc().getBlockNumber().then((block) => ({ ok: true, block }), () => ({ ok: false, block: 0 }))
    chainCache = { at: now, value }
    // a failed read is retried after 5 seconds, not 30
    value.then((v) => { if (!v.ok && chainCache?.value === value) chainCache.at = now - 25_000 })
  }
  return chainCache.value
}

/** Is this address the official token? Reads the chain for the contract's own name and symbol. */
export async function verifyToken(input: unknown) {
  const v = typeof input === "string" ? input.trim() : ""
  if (!isAddress(v)) throw new AppError("BAD_REQUEST")
  const addr = getAddress(v)
  const official = officialAddress()
  try {
    const code = await rpc().getCode(addr)
    const contract = code !== "0x"
    let name = "", symbol = "", decimals = 0
    if (contract) {
      const c = new Contract(addr, ERC20, rpc())
      ;[name, symbol, decimals] = await Promise.all([c.name().catch(() => ""), c.symbol().catch(() => ""), c.decimals().then(Number).catch(() => 0)])
    }
    return { ok: true, official: Boolean(official && official.toLowerCase() === addr.toLowerCase()), contract, name, symbol, decimals }
  } catch {
    throw new AppError("CHAIN_UNREACHABLE", undefined, 502)
  }
}

/** Checks a launch transaction: it went to the launchpad factory (when one is set), succeeded, minted exactly one new token, and that token is the approved one. */
export async function verifyLaunch(input: unknown) {
  const v = typeof input === "string" ? input.trim() : ""
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new AppError("BAD_REQUEST")
  let receipt
  try {
    receipt = await rpc().getTransactionReceipt(v)
  } catch {
    throw new AppError("CHAIN_UNREACHABLE", undefined, 502)
  }
  if (!receipt) throw new AppError("NOT_FOUND", undefined, 404)
  const factory = config.launchpadFactory
  const toFactory = receipt.to?.toLowerCase() === factory
  const factoryEvent = receipt.logs.some((l) => l.address.toLowerCase() === factory)
  const minted = [...new Set(receipt.logs.filter((l) => l.topics[0] === TRANSFER && l.topics[1] === ZERO_TOPIC).map((l) => l.address.toLowerCase()))]
  const tokenAddr = minted.length === 1 ? getAddress(minted[0]) : null
  const official = officialAddress()
  const approved = Boolean(official && tokenAddr && official.toLowerCase() === tokenAddr.toLowerCase())
  let token: { name: string; symbol: string; address: string } | undefined
  if (tokenAddr) {
    const c = new Contract(tokenAddr, ERC20, rpc())
    const [name, symbol] = await Promise.all([c.name().catch(() => ""), c.symbol().catch(() => "")])
    token = { name, symbol, address: tokenAddr }
  }
  const checks = [
    { label: "Transaction succeeded", pass: receipt.status === 1 },
    ...(factory ? [{ label: `Sent to the ${config.launchpadName || "launchpad"} launch factory`, pass: toFactory && factoryEvent }] : []),
    { label: "Created exactly one new token", pass: minted.length === 1 },
    { label: "Matches the approved token", pass: approved },
  ]
  const note = approved ? "This is the official launch." : official ? "This launch is not the approved token." : "No token has been approved yet."
  return { ok: true, checks, note, token }
}

/* ── holder sign-in (EIP-4361 style message) ───────────────────── */

const nonces = new Map<string, number>()

export function siweNonce() {
  const n = id(12)
  nonces.set(n, Date.now() + 5 * 60_000)
  for (const [k, exp] of nonces) if (exp < Date.now()) nonces.delete(k)
  return { chainId: config.chainId, domain: new URL(config.publicOrigin).host, uri: `${config.publicOrigin}/community`, nonce: n }
}

function parseMessage(msg: string) {
  const lines = msg.split("\n")
  const field = (name: string) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2) ?? null
  return {
    domain: lines[0]?.replace(/ wants you to sign in with your Ethereum account:$/, "") ?? "",
    address: lines[1]?.trim() ?? "",
    uri: field("URI"),
    chainId: Number(field("Chain ID")),
    nonce: field("Nonce"),
    issuedAt: field("Issued At"),
  }
}

export async function siweVerify(body: Record<string, unknown>) {
  const message = typeof body.message === "string" ? body.message : ""
  const signature = typeof body.signature === "string" ? body.signature : ""
  const m = parseMessage(message)
  const host = new URL(config.publicOrigin).host
  if (m.domain !== host || m.chainId !== config.chainId || !m.nonce || !nonces.has(m.nonce)) throw new AppError("BAD_MESSAGE")
  if (!m.issuedAt || Math.abs(Date.parse(m.issuedAt) - Date.now()) > 10 * 60_000) throw new AppError("BAD_MESSAGE")
  nonces.delete(m.nonce)
  let addr: string
  try {
    addr = verifyMessage(message, signature)
  } catch {
    throw new AppError("BAD_SIGNATURE")
  }
  if (!isAddress(m.address) || getAddress(m.address) !== addr) throw new AppError("BAD_SIGNATURE")
  const rec = tokenRecord()
  let holder = false
  if (rec.status === "live" && rec.address) {
    try {
      const erc = new Contract(rec.address, ["function balanceOf(address) view returns (uint256)"], rpc())
      const bal: bigint = await erc.balanceOf(addr)
      holder = bal >= BigInt(config.holderMin) * 10n ** 18n
    } catch {
      throw new AppError("CHAIN_UNREACHABLE")
    }
  }
  const ttl = 12 * 3600
  return { ok: true, holder, expiresIn: holder ? ttl : 0, tokenStatus: rec.status, proof: holder ? issueHolderProof(ttl * 1000) : null }
}

/* ── polls & treasury ──────────────────────────────────────────── */

db.exec(`
CREATE TABLE IF NOT EXISTS treasury_month (
  month TEXT PRIMARY KEY,
  fees_received_eth TEXT NOT NULL,
  balance_eth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`)

export function polls() {
  const rows = db.prepare("SELECT question, open, closes_at FROM poll ORDER BY created_at DESC").all() as { question: string; open: number; closes_at: number }[]
  return {
    ok: true,
    tokenStatus: tokenRecord().status,
    polls: rows.map((p) => ({ title: { en: p.question }, state: p.open && (!p.closes_at || p.closes_at > Date.now()) ? "open" : "closed" })),
  }
}

export function treasury() {
  const statements = db.prepare("SELECT month, fees_received_eth, balance_eth FROM treasury_month ORDER BY month DESC").all()
  return { ok: true, statements }
}

export function addTreasuryMonth(b: Record<string, unknown>) {
  const month = String(b.month ?? "")
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError("BAD_REQUEST")
  const num = (x: unknown) => (typeof x === "string" || typeof x === "number") && /^\d+(\.\d+)?$/.test(String(x)) ? String(x) : null
  const fees = num(b.fees_received_eth), bal = num(b.balance_eth)
  if (!fees || !bal) throw new AppError("BAD_REQUEST")
  db.prepare("INSERT INTO treasury_month (month, fees_received_eth, balance_eth, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(month) DO UPDATE SET fees_received_eth = excluded.fees_received_eth, balance_eth = excluded.balance_eth").run(month, fees, bal, Date.now())
  return { ok: true }
}
