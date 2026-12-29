import { useEffect, useState } from "react"

import { capi } from "./api.ts"
import { BRAND } from "./brand.ts"

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<any> }
  }
}

interface Token {
  status: "disabled" | "test" | "pending_verification" | "live" | "paused"
  symbol?: string
  address: string | null
  chainId: number
  chainName: string
  rpcUrl: string
  explorer: string
  launchpad: { name: string; factory: string } | null
  launchTx: string | null
  treasury: string | null
}

const STATUS: Record<string, [string, number]> = {
  disabled: ["Not launched yet", 0],
  test: ["Test token", 0],
  pending_verification: ["Launch being verified", 2],
  live: ["Live and verified", 4],
  paused: ["Paused", 4],
}
const STEPS = ["Announced", "Launched", "Checked on chain", "Approved", "Live"]

type Check =
  | { kind: "token"; ok: boolean; official?: boolean; contract?: boolean; name?: string; symbol?: string; error?: { code: string } }
  | { kind: "launch"; ok: boolean; checks?: { label: string; pass: boolean }[]; note?: string; token?: { name: string; symbol: string; address: string }; error?: { code: string } }

export function CommunityPage() {
  const [tok, setTok] = useState<Token | null>(null)
  const [chain, setChain] = useState<{ ok: boolean; block: number } | null>(null)
  const [polls, setPolls] = useState<{ polls: { title: string | { en: string }; state: string }[]; tokenStatus: string } | null>(null)
  const [tre, setTre] = useState<{ month: string; fees_received_eth: string; balance_eth: string }[] | null>(null)
  const [input, setInput] = useState("")
  const [check, setCheck] = useState<Check | null>(null)
  const [busy, setBusy] = useState(false)
  const [signMsg, setSignMsg] = useState<string | null>(null)

  useEffect(() => {
    capi<Token>("/token").then(setTok).catch(() => {})
    capi<{ ok: boolean; block: number }>("/chain").then(setChain).catch(() => setChain({ ok: false, block: 0 }))
    capi<{ polls: { title: string | { en: string }; state: string }[]; tokenStatus: string }>("/polls").then(setPolls).catch(() => {})
    capi<{ statements: { month: string; fees_received_eth: string; balance_eth: string }[] }>("/treasury").then((r) => setTre(r.statements ?? [])).catch(() => {})
  }, [])

  const v = input.trim()
  const isAddr = /^0x[0-9a-fA-F]{40}$/.test(v)
  const isTx = /^0x[0-9a-fA-F]{64}$/.test(v)

  async function runCheck() {
    setBusy(true)
    setCheck(null)
    try {
      if (isAddr) setCheck({ ...(await capi(`/verify/token?address=${encodeURIComponent(v)}`)), kind: "token" } as Check)
      else setCheck({ ...(await capi(`/verify/launch?tx=${encodeURIComponent(v)}`)), kind: "launch" } as Check)
    } catch {
      setCheck({ kind: isAddr ? "token" : "launch", ok: false, error: { code: "offline" } } as Check)
    }
    setBusy(false)
  }

  async function signIn() {
    setSignMsg(null)
    const eth = window.ethereum
    if (!eth) return setSignMsg("No wallet found in this browser.")
    try {
      const [acct] = (await eth.request({ method: "eth_requestAccounts" })) as string[]
      const n = await capi<{ chainId: number; domain: string; uri: string; nonce: string }>("/siwe/nonce", {})
      const hex = `0x${n.chainId.toString(16)}`
      try {
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] })
      } catch (e) {
        if ((e as { code?: number }).code === 4902)
          await eth.request({
            method: "wallet_addEthereumChain",
            params: [{ chainId: hex, chainName: tok?.chainName ?? "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [tok?.rpcUrl ?? "https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: [tok?.explorer ?? "https://robinhoodchain.blockscout.com"] }],
          })
        else throw e
      }
      const message = [
        `${n.domain} wants you to sign in with your Ethereum account:`,
        acct,
        "",
        `Sign in to the ${BRAND.name} community to check holder status. This does not move funds.`,
        "",
        `URI: ${n.uri}`,
        "Version: 1",
        `Chain ID: ${n.chainId}`,
        `Nonce: ${n.nonce}`,
        `Issued At: ${new Date().toISOString()}`,
      ].join("\n")
      const signature = await eth.request({ method: "personal_sign", params: [message, acct] })
      const r = await capi<{ ok: boolean; holder?: boolean; expiresIn?: number; tokenStatus?: string; proof?: string; error?: { code: string } }>("/siwe/verify", { message, signature })
      if (!r.ok) return setSignMsg(`Sign-in failed (${r.error?.code ?? "error"}).`)
      if (r.proof) sessionStorage.setItem("app.proof", r.proof)
      setSignMsg(r.holder ? `Holder confirmed. Your proof lasts ${Math.round((r.expiresIn ?? 0) / 60)} minutes.` : r.tokenStatus !== "live" ? "Holder features start after the token launches." : "This wallet doesn't hold the token.")
    } catch {
      setSignMsg("Sign-in was cancelled.")
    }
  }

  const [label, step] = tok ? (STATUS[tok.status] ?? [tok.status, 0]) : ["Loading…", 0]
  const link = (kind: string, a: string) => (tok ? `${tok.explorer}/${kind}/${a}` : "#")
  return (
    <section className="page">
      <h1>Community</h1>
      <p className="lede">The community token is separate from the chat. Chatting and every game stay free for everyone. This page shows the official token and lets you check any token or launch before you trust it.</p>

      <h2>Official token</h2>
      <div className="card">
        <p className="pixel"><b>{label}</b></p>
        <ol className="steps-row" aria-label="Launch progress">
          {STEPS.map((s, i) => <li key={s} className={i < step || step === 4 ? "on" : ""}>{s}</li>)}
        </ol>
        {tok?.address ? (
          <>
            <p className="mono small">{tok.address}</p>
            <div className="row">
              <button className="btn small" onClick={() => navigator.clipboard?.writeText(tok.address!)}>Copy address</button>
              <a className="btn small ghost" href={link("token", tok.address)} target="_blank" rel="noreferrer">View on explorer</a>
              {tok.launchTx && <a className="btn small ghost" href={link("tx", tok.launchTx)} target="_blank" rel="noreferrer">Launch transaction</a>}
            </div>
          </>
        ) : (
          <p className="small muted">No official address yet. Any token using this name before launch isn't ours.</p>
        )}
        {tok && <p className="small muted">{tok.chainName} (chain {tok.chainId}) · {tok.launchpad && <>launches only through {tok.launchpad.name} (factory <span className="mono">{tok.launchpad.factory}</span>) · </>}{chain ? (chain.ok ? `block ${chain.block.toLocaleString()}` : "chain unavailable") : "checking chain…"}</p>}
      </div>

      <h2>Check a token or launch</h2>
      <p className="small muted">Paste a token address (0x and 40 characters) or a launch transaction hash (0x and 64 characters). The check reads the chain directly.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (isAddr || isTx) runCheck() }}>
        <input type="text" className="grow" value={input} onChange={(e) => setInput(e.target.value)} placeholder="0x…" aria-label="Token address or launch transaction" />
        <button className="btn primary" disabled={busy || !(isAddr || isTx)}>{busy ? "Checking…" : "Check"}</button>
      </form>
      {v && !isAddr && !isTx && <p className="small muted">That doesn't look like an address or a transaction hash yet.</p>}
      {check && <CheckResult c={check} />}

      <h2>Holder sign-in</h2>
      <p className="small muted">Sign one free message with your wallet to confirm you hold the token. Your chats are never linked to your wallet.</p>
      <button className="btn" onClick={signIn}>Sign in with wallet</button>
      {signMsg && <p className="banner">{signMsg}</p>}

      <h2>Polls</h2>
      {!polls ? (
        <p className="muted small">Loading…</p>
      ) : polls.polls.length === 0 ? (
        <p className="muted">{polls.tokenStatus === "live" ? "No polls yet." : "Polls open after the token launches."}</p>
      ) : (
        <ul className="status-list">
          {polls.polls.map((p, i) => (
            <li key={i} className="card">
              <span>{typeof p.title === "string" ? p.title : p.title.en}</span>
              <b className={p.state === "open" ? "good" : "muted"}>{p.state === "open" ? "Open" : "Closed"}</b>
            </li>
          ))}
        </ul>
      )}

      <h2>Treasury</h2>
      {tok?.treasury && <p className="small">Address: <a className="mono" href={link("address", tok.treasury)} target="_blank" rel="noreferrer">{tok.treasury}</a></p>}
      {!tre ? (
        <p className="muted small">Loading…</p>
      ) : tre.length === 0 ? (
        <p className="muted">Monthly statements appear here once there's something to report.</p>
      ) : (
        <table className="table small">
          <thead>
            <tr><th>Month</th><th>Fees received</th><th>Balance</th></tr>
          </thead>
          <tbody>
            {tre.map((s) => <tr key={s.month}><td>{s.month}</td><td>{s.fees_received_eth} ETH</td><td>{s.balance_eth} ETH</td></tr>)}
          </tbody>
        </table>
      )}
    </section>
  )
}

function CheckResult({ c }: { c: Check }) {
  if (c.kind === "token") {
    if (!c.ok) return <p className="banner warn">{c.error?.code === "BAD_REQUEST" ? "That isn't an address." : "The chain couldn't be reached. Try again in a minute."}</p>
    return (
      <div className={`card ${c.official ? "sky" : "blush"}`}>
        <p className="pixel"><b>{c.official ? "This is the official token." : "This is not the official token."}</b></p>
        <p className="small">{c.contract ? `${c.name ?? "Unnamed"} (${c.symbol ?? "?"})` : "No token contract at this address."}</p>
      </div>
    )
  }
  if (!c.ok) return <p className="banner warn">{c.error?.code === "BAD_REQUEST" ? "That isn't a transaction hash." : "No launch found for that transaction."}</p>
  const valid = (c.checks ?? []).every((x) => x.pass)
  return (
    <div className={`card ${valid ? "sky" : "blush"}`}>
      <p className="pixel"><b>{valid ? "Every check passed." : "Some checks failed."}</b></p>
      <ul className="small">{(c.checks ?? []).map((x, i) => <li key={i} className={x.pass ? "good" : "bad"}>{x.pass ? "Pass" : "Fail"}: {x.label}</li>)}</ul>
      {c.token && <p className="small">{c.token.name} ({c.token.symbol}) · <span className="mono">{c.token.address}</span></p>}
      {c.note && <p className="small muted">{c.note}</p>}
    </div>
  )
}
