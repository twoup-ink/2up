import { Avatar } from "./pixel/Avatar.tsx"
import { type ReactNode, useEffect, useState } from "react"

import { ALL_FLAGS, api, ApiError, BADGES, type ContactItem, contacts, continentsOf, currentStreak, flag, inboxCache, liveContacts, passport, pollInbox, prefs, setStreaks } from "./api.ts"
import { allowNotify, canNotify, downloadCalendar, notifyState, scheduleReminder } from "./remind.ts"
import { GROUPS, gameInfo, LANGUAGE_GAMES } from "./games.tsx"
import { countryName, errText, fmtDate, reportCat, t } from "./text.ts"
import { A, app, go, Modal, openStart, toast, Turnstile, useStore } from "./ui.tsx"

/* ── games catalogue ───────────────────────────────────────────── */

export function GamesPage() {
  const pp = useStore(passport)
  return (
    <section className="page games-page">
      <header className="page-side">
        <h1>18 games for two</h1>
        <p className="lede">Every game runs inside the chat, next to your conversation. The server checks every move, so nobody can peek or cheat.</p>
        <div className="side-screen">
          <span className="side-screen-title">Game select</span>
          <nav className="side-menu" aria-label="Game groups">
            {GROUPS.map(([k, name, ids]) => (
              <a key={k} href={`#games-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`games-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) }}>
                <span>{name}</span>
                <b>{ids.filter((id) => pp.gamesFinished.includes(id)).length}/{ids.length}</b>
              </a>
            ))}
          </nav>
          <div className="side-meter" role="img" aria-label={`${pp.gamesFinished.length} of 18 games finished`}>
            {Array.from({ length: 18 }, (_, i) => <i key={i} className={i < pp.gamesFinished.length ? "on" : ""} />)}
          </div>
          <p className="side-note">{pp.gamesFinished.length} of 18 finished on this device. A game counts when you play it to the end.</p>
          <button className="btn big side-go" onClick={() => { prefs.set({ intent: "play" }); openStart() }}>Find someone to play with</button>
        </div>
      </header>
      {GROUPS.map(([k, name, ids]) => (
        <div key={k} id={`games-${k}`} className="game-group">
          <h2>{name}</h2>
          <div className="game-grid">
            {ids.map((id) => {
              const g = gameInfo(id)
              return (
                <div key={id} className="card game-card static">
                  <span className="game-name">{g.en}{pp.gamesFinished.includes(id) ? <span className="good small"> · finished</span> : null}</span>
                  <span className="game-rule">{g.rule}</span>
                  {LANGUAGE_GAMES.includes(id) && <span className="muted small">Needs a shared language</span>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="cta games-cta">
        <button className="btn primary big" onClick={() => { prefs.set({ intent: "play" }); openStart() }}>Find someone to play with</button>
      </div>
    </section>
  )
}

/* ── passport ──────────────────────────────────────────────────── */

export function PassportPage() {
  const p = useStore(passport)
  const streak = currentStreak(p)
  const cont = continentsOf(p)
  return (
    <section className="page">
      <h1>Passport</h1>
      <p className="lede">Flags, badges and streaks from your chats. Kept only in this browser and never sent anywhere. A chat counts once you've both sent a few messages.</p>
      {p.paused && <p className="banner warn">Tracking is paused. New chats aren't recorded.</p>}
      <div className="stats">
        <div className="card"><b className="pixel">{p.chats}</b><span className="small muted">chats</span></div>
        <div className="card"><b className="pixel">{p.flags.length}<span className="muted">/{ALL_FLAGS}</span></b><span className="small muted">flags</span></div>
        <div className="card"><b className="pixel">{cont.length}<span className="muted">/6</span></b><span className="small muted">continents</span></div>
        <div className="card"><b className="pixel">{p.badges.length}<span className="muted">/{BADGES.length}</span></b><span className="small muted">badges</span></div>
      </div>

      <h2>Flags</h2>
      {p.flags.length ? (
        <p className="flags">{p.flags.map((c) => <span key={c} title={countryName(c)}>{flag(c)}</span>)}</p>
      ) : (
        <p className="muted">A flag is added when your partner chooses to show their country.</p>
      )}

      <h2>Badges</h2>
      <ul className="badges">
        {BADGES.map((b) => {
          const on = p.badges.includes(b.id)
          const prog = Math.min(b.test(p), b.target)
          return (
            <li key={b.id} className={`card ${on ? "sky" : "mist"}`}>
              <b className="pixel">{b.label}</b>
              <span className="small muted">{on ? "Earned" : `${prog} of ${b.target}`}</span>
            </li>
          )
        })}
      </ul>

      <h2>Streaks</h2>
      <label className="check">
        <input type="checkbox" checked={p.streaksOn} onChange={(e) => setStreaks(e.target.checked)} />
        <span>Count days in a row with at least one chat. Turning this off clears the days.</span>
      </label>
      {p.streaksOn && <p className="small">Current streak: <b>{streak}</b> day{streak === 1 ? "" : "s"} · best: <b>{Math.max(p.bestStreak, streak)}</b></p>}

      <h2>Games finished</h2>
      <p className="small">{p.gamesFinished.length ? p.gamesFinished.map(t).join(", ") : "None yet. Finish a game in a chat to add it here."}</p>
      <p className="small muted">Co-op games finished together in {p.coopRooms.length} chat{p.coopRooms.length === 1 ? "" : "s"} · language practice chats: {p.practiceChats}</p>

      <div className="row cta">
        <button className="btn" onClick={() => passport.set({ paused: !p.paused })}>{p.paused ? "Resume tracking" : "Pause tracking"}</button>
        <button className="btn danger" onClick={() => confirm("Clear your Passport in this browser? This can't be undone.") && passport.clear()}>Clear Passport</button>
      </div>
    </section>
  )
}

/* ── contacts: meet-again passes and saved contacts ────────────── */

export function ContactsPage() {
  const { items } = useStore(contacts)
  const { byLocal } = useStore(inboxCache)
  const live = liveContacts(items)
  const pending = items.filter((x) => x.kind === "pending" || x.kind === "pendingContact").length

  useEffect(() => {
    const poll = () => pollInbox(scheduleReminder)
    poll()
    const i = setInterval(poll, 15_000)
    return () => clearInterval(i)
  }, [])

  const needSession = (e: unknown) => {
    if ((e as ApiError).code === "SESSION_EXPIRED") {
      go("/chat?next=/contacts")
      return true
    }
    return false
  }

  const [suggest, setSuggest] = useState<ContactItem | null>(null)
  const [notify, setNotify] = useState(notifyState)
  async function invite(c: ContactItem, windowStart?: number) {
    try {
      await api("/v1/returns/invite", windowStart ? { token: c.token, mode: "window", windowStart } : { token: c.token, mode: "live" })
      setSuggest(null)
      toast(windowStart ? `Suggested ${fmtWhen(windowStart)}. Waiting for a reply…` : "Invite sent. Waiting for a reply…")
      pollInbox()
    } catch (e) {
      if (needSession(e)) return
      const err = e as ApiError
      if (err.code === "RATE_LIMITED" && err.extra.retryAfter) toast(`You can invite again at ${new Date(err.extra.retryAfter as number).toLocaleTimeString()}.`)
      else toast(errText(err.code === "UNAVAILABLE" ? "generic" : err.code))
    }
  }
  async function respond(c: ContactItem, inviteId: string, accept: boolean) {
    try {
      const r = await api<{ roomId?: string }>("/v1/returns/respond", { token: c.token, inviteId, accept })
      if (r.roomId) go("/chat")
      pollInbox()
    } catch (e) {
      if (needSession(e)) return
      toast(errText((e as ApiError).code === "BUSY" ? "BUSY" : "UNAVAILABLE"))
    }
  }
  async function revoke(c: ContactItem, block: boolean) {
    if (!confirm(block ? "Block this person? The link ends for both of you and you won't be matched again." : "Remove this link? It ends for both of you.")) return
    try {
      await api("/v1/returns/revoke", { token: c.token, block })
    } catch {
      /* removed locally either way */
    }
    contacts.set({ items: contacts.get().items.filter((x) => x.local !== c.local) })
  }
  const edit = (c: ContactItem, patch: Partial<ContactItem>) => contacts.set({ items: contacts.get().items.map((x) => (x.local === c.local ? { ...x, ...patch } : x)) })

  return (
    <section className="page contacts-page">
      <header className="page-side">
        <h1>Contacts</h1>
        <p className="lede">People you both chose to meet again. Nothing here names you: the link lives only in this browser.</p>
        <div className="side-screen">
          <span className="side-screen-title">How long it lasts</span>
          <dl className="side-facts">
            <div><dt>7 days</dt><dd>A meet-again pass. It renews each time you really chat.</dd></div>
            <div><dt>1 year</dt><dd>A saved contact, once you both choose Save as contact.</dd></div>
            <div><dt>0</dt><dd>Names, numbers or handles shared to make this work.</dd></div>
          </dl>
        </div>
      </header>
      {pending > 0 && <p className="banner">{pending} choice{pending === 1 ? "" : "s"} waiting for the other person. They show up here once both of you say yes.</p>}
      {live.length === 0 && (
        <div className="empty-contacts">
          <div className="save-slots" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <div key={n} className="save-slot">
                <b>?</b>
                <span>Slot {n}</span>
                <small>Empty</small>
              </div>
            ))}
          </div>
          <p className="empty-line">No one here yet. This is how a slot gets filled:</p>
          <ol className="stages">
            <li>
              <b>Have a real chat</b>
              <p>About ten messages and three minutes with the same person.</p>
            </li>
            <li>
              <b>Both tap Meet again</b>
              <p>It appears above the chat. Nobody is told unless you both say yes.</p>
            </li>
            <li>
              <b>Find each other here</b>
              <p>Invite them to chat now, or suggest a time that suits you both.</p>
            </li>
          </ol>
          <div className="cta">
            <button className="btn primary big" onClick={() => openStart()}>Start chatting</button>
          </div>
        </div>
      )}
      {live.map((c, n) => {
        const box = byLocal[c.local]
        const invs = box?.invitations ?? []
        const incoming = invs.find((x) => !x.fromMe && x.state === "pending")
        const outgoing = invs.find((x) => x.fromMe && x.state === "pending")
        const accepted = invs.find((x) => x.state === "accepted" && x.roomId)
        const agreed = invs.find((x) => x.state === "agreed" && x.windowStart)
        const left = c.expiresAt ? c.expiresAt - Date.now() : null
        return (
          <div key={c.local} className="card contact">
            <div className="row between">
              <div className="row tight">
                <span className={`avatar ${box?.partnerOnline ? "online" : ""}`} aria-hidden="true" />
                <input type="text" className="nick" aria-label="Nickname" maxLength={24} value={c.nickname} placeholder={c.kind === "contact" ? `Contact ${n + 1}` : `Pass ${n + 1}`} onChange={(e) => edit(c, { nickname: e.target.value.slice(0, 24) })} />
              </div>
              <span className="small">{box?.partnerOnline ? <span className="good">Online now</span> : <span className="muted">Not online</span>}</span>
            </div>
            <p className="small muted">
              {c.kind === "contact" ? "Saved contact" : "7-day pass"}
              {c.expiresAt && ` · valid until ${fmtDate(c.expiresAt)}`}
              {left !== null && left < 3 * 86_400_000 && c.kind === "pass" && <span className="warn"> · expires soon, chat again to keep it</span>}
            </p>
            {incoming ? (
              <div className="row">
                <span className="small">{incoming.mode === "window" && incoming.windowStart ? <><b>Suggests a chat</b> {fmtWhen(incoming.windowStart)}.</> : <b>Wants to chat now.</b>}</span>
                <button className="btn small primary" onClick={() => respond(c, incoming.inviteId, true)}>Accept</button>
                <button className="btn small" onClick={() => respond(c, incoming.inviteId, false)}>Decline</button>
              </div>
            ) : accepted && accepted.fromMe ? (
              <div className="row">
                <span className="small">Your invite was accepted.</span>
                <button className="btn small primary" onClick={() => go("/chat")}>Open chat</button>
              </div>
            ) : outgoing ? (
              <p className="small">{outgoing.mode === "window" && outgoing.windowStart ? `You suggested ${fmtWhen(outgoing.windowStart)}. Waiting for a reply…` : "Invite sent. Waiting for a reply…"}</p>
            ) : (
              <div className="row">
                {agreed?.windowStart && (
                  <span className="agreed">
                    <span className="small good">Time agreed: {fmtWhen(agreed.windowStart)}.</span>
                    <button className="btn small" onClick={() => downloadCalendar(c, agreed)}>Add to calendar</button>
                    {canNotify() && (notify === "granted" ? (
                      <span className="small muted">This browser will remind you.</span>
                    ) : notify === "default" ? (
                      <button className="btn small" onClick={async () => { setNotify((await allowNotify()) ? "granted" : notifyState()); }}>Remind me in this browser</button>
                    ) : null)}
                  </span>
                )}
                <button className="btn small primary" onClick={() => invite(c)}>Invite to chat now</button>
                <button className="btn small" onClick={() => setSuggest(c)}>Suggest a time</button>
              </div>
            )}
            <div className="row">
              {c.kind === "contact" && (
                <label className="check small">
                  <input type="checkbox" checked={Boolean(c.presenceOn)} onChange={(e) => { edit(c, { presenceOn: e.target.checked }); setTimeout(pollInbox, 50) }} />
                  Show when I'm online
                </label>
              )}
              <button className="link small" onClick={() => revoke(c, false)}>Remove</button>
              <button className="link small danger" onClick={() => revoke(c, true)}>Block</button>
            </div>
          </div>
        )
      })}
      {suggest && <SuggestTime onClose={() => setSuggest(null)} onPick={(at) => invite(suggest, at)} />}
    </section>
  )
}

/** "today 20:00", "tomorrow 09:30", or a full date further out. */
function fmtWhen(at: number): string {
  const d = new Date(at)
  const day = (x: Date) => x.toDateString()
  const now = new Date()
  const tomorrow = new Date(now.getTime() + 86_400_000)
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (day(d) === day(now)) return `today at ${hm}`
  if (day(d) === day(tomorrow)) return `tomorrow at ${hm}`
  return d.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })
}

/** Times your partner can say yes to: the next few evenings and round hours, within the two days the server allows. */
function SuggestTime({ onClose, onPick }: { onClose: () => void; onPick: (at: number) => void }) {
  const now = Date.now()
  const at = (dayOffset: number, h: number) => {
    const d = new Date(now + dayOffset * 86_400_000)
    d.setHours(h, 0, 0, 0)
    return d.getTime()
  }
  const inHour = Math.ceil((now + 60 * 60_000) / 1_800_000) * 1_800_000
  const options = [inHour, at(0, 20), at(0, 22), at(1, 9), at(1, 13), at(1, 20)]
    .filter((x) => x >= now + 15 * 60_000 && x <= now + 48 * 3_600_000)
    .filter((x, i, a) => a.indexOf(x) === i)
    .sort((a, b) => a - b)
  const [custom, setCustom] = useState("")
  const toLocal = (ms: number) => new Date(ms - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  return (
    <Modal title="Suggest a time" onClose={onClose}>
      <p className="muted small">Your contact can accept or decline. When the time comes, either of you taps Invite to chat now.</p>
      <div className="chips">
        {options.map((x) => (
          <button key={x} className="chip" onClick={() => onPick(x)}>{fmtWhen(x)}</button>
        ))}
      </div>
      <label className="field">
        <span className="small">Or pick a time</span>
        <input type="datetime-local" value={custom} min={toLocal(now + 15 * 60_000)} max={toLocal(now + 48 * 3_600_000)} onChange={(e) => setCustom(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn primary" disabled={!custom} onClick={() => onPick(new Date(custom).getTime())}>Suggest this time</button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

/* ── settings ──────────────────────────────────────────────────── */

export function SettingsPage() {
  const p = useStore(prefs)
  const toggle = (key: "sound" | "translate" | "shareCountry" | "largeText" | "reduceMotion", label: string, note?: string) => (
    <label className="check setting">
      <input type="checkbox" checked={p[key]} onChange={(e) => prefs.set({ [key]: e.target.checked, ...(key === "shareCountry" ? { shareCountryAsked: true } : {}) })} />
      <span>
        {label}
        {note && <span className="muted small"> {note}</span>}
      </span>
    </label>
  )
  const clear = (what: string, run: () => void) => {
    if (!confirm(`${what}? This can't be undone.`)) return
    run()
    toast("Cleared.")
  }
  return (
    <section className="page narrow">
      <h1>Settings</h1>
      <p className="lede">Everything here is saved only on this device.</p>

      <div className="card">
        <h2>General</h2>
        {toggle("sound", "Sounds", "A chime when a partner is found, and a dot in the tab title for messages that arrive while you're on another tab.")}
        {toggle("translate", "Offer translation", "Adds a Translate button to chats. Nothing is translated until you turn it on in a chat and tap Show translation.")}
        {toggle("shareCountry", "Show my country to partners", "Applies from your next session.")}
      </div>

      <div className="card">
        <h2>Appearance</h2>
        {toggle("largeText", "Larger text")}
        {toggle("reduceMotion", "Reduce motion", "Stops the drifting clouds, sea and running player.")}
      </div>

      <div className="card">
        <h2>Data on this device</h2>
        <div className="setting-row">
          <div>
            <b>Clear passport</b>
            <p className="muted small">Flags, badges and counts. Contacts stay.</p>
          </div>
          <button className="btn small" onClick={() => clear("Clear your passport", () => passport.clear())}>Clear</button>
        </div>
        <div className="setting-row">
          <div>
            <b>Clear contacts</b>
            <p className="muted small">Removes saved meet-again passes from this browser.</p>
          </div>
          <button className="btn small" onClick={() => clear("Clear all contacts", () => contacts.clear())}>Clear</button>
        </div>
        <div className="setting-row">
          <div>
            <b>Clear settings</b>
            <p className="muted small">Topics, region, language and the choices on this page go back to default.</p>
          </div>
          <button className="btn small" onClick={() => clear("Reset all settings", () => prefs.clear())}>Clear</button>
        </div>
      </div>
    </section>
  )
}

/* ── case page ─────────────────────────────────────────────────── */

interface Case {
  category: string
  state: "received" | "in_review" | "actioned" | "closed"
  createdAt: number | string
  actions: { action: string; at: number | string }[]
  appeals: unknown[]
}
const CASE_STATE: Record<string, [string, string]> = {
  received: ["Received", "Your case is in the queue for review."],
  in_review: ["In review", "Someone is looking at it now."],
  actioned: ["Action taken", "The review is done and action was taken."],
  closed: ["Closed", "The review is done. No further action is planned."],
}

export function CasePage({ receipt }: { receipt: string }) {
  const [c, setC] = useState<Case | null>(null)
  const [missing, setMissing] = useState(false)
  const [note, setNote] = useState("")
  const [sent, setSent] = useState(false)
  const load = () => api<{ case: Case }>(`/v1/case/${encodeURIComponent(receipt)}`).then((r) => setC(r.case)).catch(() => setMissing(true))
  useEffect(() => {
    load()
  }, [receipt])
  if (missing)
    return (
      <section className="page narrow">
        <h1>Case not found</h1>
        <p className="lede">We couldn't find a case with that number. Check the link and try again.</p>
      </section>
    )
  if (!c) return <section className="page narrow"><p className="muted pixel">Loading…</p></section>
  const [name, desc] = CASE_STATE[c.state] ?? [c.state, ""]
  return (
    <section className="page narrow">
      <h1>Case</h1>
      <p className="mono">{receipt}</p>
      <div className="card">
        <p className="pixel"><b>Status: {name}</b></p>
        <p className="small">{desc}</p>
        <p className="small muted">Reason: {reportCat(c.category)} · opened {fmtDate(c.createdAt)}</p>
      </div>
      <ol className="steps-row" aria-label="Progress">
        {["received", "in_review", "closed"].map((s) => {
          const order = ["received", "in_review", c.state === "actioned" ? "actioned" : "closed"]
          const at = order.indexOf(c.state)
          const i = ["received", "in_review", "closed"].indexOf(s)
          return <li key={s} className={i <= at ? "on" : ""}>{i === 2 ? (c.state === "actioned" ? "Action taken" : "Closed") : CASE_STATE[s][0]}</li>
        })}
      </ol>
      {c.actions.length > 0 && (
        <>
          <h2>Actions</h2>
          <ul className="small">{c.actions.map((a, i) => <li key={i}>{a.action} · {fmtDate(a.at)}</li>)}</ul>
        </>
      )}
      {c.appeals.length > 0 && <p className="banner">Appeal received. It will be reviewed by someone new.</p>}
      {c.appeals.length === 0 && c.state !== "received" && !sent && (
        <div className="card mist">
          <h3>Appeal</h3>
          <p className="small muted">Think the decision is wrong? Tell us why. You can appeal once.</p>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} aria-label="Appeal" placeholder="What should we look at again?" />
          <button
            className="btn primary"
            disabled={!note.trim()}
            onClick={async () => {
              try {
                await api(`/v1/case/${encodeURIComponent(receipt)}/appeal`, { note: note.trim() })
                setSent(true)
                toast("Appeal sent.")
                load()
              } catch (e) {
                toast(errText(e))
              }
            }}
          >
            Send appeal
          </button>
        </div>
      )}
      <p className="muted small">Bookmark this page to check back. Anyone with the case number can see its status, so keep it to yourself.</p>
    </section>
  )
}

/* ── status ────────────────────────────────────────────────────── */

export function StatusPage() {
  const [s, setS] = useState<{ checks: Record<string, boolean>; at: string } | null>(null)
  const [down, setDown] = useState(false)
  useEffect(() => {
    const load = () =>
      api<{ checks: Record<string, boolean>; at: string }>("/v1/status")
        .then((x) => {
          setS(x)
          setDown(false)
        })
        .catch(() => setDown(true))
    load()
    const i = setInterval(load, 15_000)
    return () => clearInterval(i)
  }, [])
  const rows: [string, string][] = [["database", "Sessions and reports"], ["realtime", "Live chat"], ["matching", "Matching"]]
  const allOk = s && s.checks.database && s.checks.realtime
  return (
    <section className="page narrow">
      <h1>Status</h1>
      {down ? (
        <p className="banner warn">The service can't be reached right now. This page retries every 15 seconds.</p>
      ) : s ? (
        <>
          <p className={`banner ${allOk ? "" : "warn"}`}>{allOk ? "All systems normal." : "Some parts are having trouble."}</p>
          <ul className="status-list">
            {rows.map(([k, name]) => (
              <li key={k} className="card">
                <span>{name}</span>
                <b className={s.checks[k] ? "good" : "bad"}>{s.checks[k] ? "Working" : k === "matching" ? "Paused" : "Having trouble"}</b>
              </li>
            ))}
          </ul>
          <p className="muted small">Checked {new Date(s.at).toLocaleString()} · refreshes every 15 seconds</p>
        </>
      ) : (
        <p className="muted pixel">Checking…</p>
      )}
    </section>
  )
}

/* ── contact form ──────────────────────────────────────────────── */

const CONTACT_TYPES: [string, string][] = [["feedback", "Feedback"], ["bug", "Something's broken"], ["abuse", "Safety concern"], ["takedown", "Legal or takedown"]]

export function ContactPage() {
  const boot = useStore(app).boot
  const [type, setType] = useState("feedback")
  const [message, setMessage] = useState("")
  const [email, setEmail] = useState("")
  const [human, setHuman] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ reference: string; caseReceipt?: string } | null>(null)
  const needHuman = Boolean(boot?.turnstileSiteKey)
  if (done)
    return (
      <section className="page narrow">
        <h1>Message sent</h1>
        <p>Thanks. Your reference: <span className="mono">{done.reference}</span></p>
        {done.caseReceipt && <p className="small">Follow it here: <A href={`/case/${done.caseReceipt}`}>case {done.caseReceipt}</A></p>}
        <A className="btn" href="/">Home</A>
      </section>
    )
  return (
    <section className="page narrow">
      <h1>Contact us</h1>
      <p className="lede">For a problem in a chat, use Report inside the chat. It's faster and can include the messages you choose.</p>
      <div className="chips">
        {CONTACT_TYPES.map(([k, name]) => (
          <button key={k} className={`chip ${type === k ? "on" : ""}`} aria-pressed={type === k} onClick={() => setType(k)}>{name}</button>
        ))}
      </div>
      <textarea value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="What would you like to tell us?" aria-label="Message" />
      <p className="small muted">{message.length}/2000</p>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email for a reply (optional)" aria-label="Email" />
      {needHuman && <Turnstile siteKey={boot!.turnstileSiteKey!} onToken={setHuman} resetKey={resetKey} />}
      <div className="row">
        <button
          className="btn primary"
          disabled={busy || !message.trim() || (needHuman && !human)}
          onClick={async () => {
            setBusy(true)
            try {
              setDone(await api<{ reference: string; caseReceipt?: string }>("/v1/contact", { type, message: message.trim(), email: email.trim() || undefined, turnstile: human }))
            } catch (e) {
              toast(errText(e))
              setResetKey((k) => k + 1)
            }
            setBusy(false)
          }}
        >
          Send message
        </button>
      </div>
    </section>
  )
}

/* ── short info pages ──────────────────────────────────────────── */

const Section = ({ h, children }: { h: string; children: ReactNode }) => (
  <>
    <h2>{h}</h2>
    {children}
  </>
)

export const INFO_PAGES = {
  about: {
    title: "About",
    lede: "2UP pairs you with one other adult for a private text chat. No account, no profile, no phone number.",
    body: (
      <>
        <div className="duo card">
          <div className="duo-seat">
            <span className="avatar c-sky" aria-hidden="true"><Avatar color="sky" right /></span>
            <p><b>1UP</b> you</p>
          </div>
          <p className="duo-line">One chat, two people, no names.</p>
          <div className="duo-seat">
            <p><b>2UP</b> a stranger</p>
            <span className="avatar c-coral" aria-hidden="true"><Avatar color="coral" girl /></span>
          </div>
        </div>
        <Section h="How a chat works">
          <ol className="stages">
            <li>
              <b>Choose</b>
              <p>Talk, play, or practice a language. Interests are optional and help find common ground.</p>
            </li>
            <li>
              <b>Match</b>
              <p>Confirm you're 18 or older. You're matched with one person as soon as someone else is looking.</p>
            </li>
            <li>
              <b>Chat and play</b>
              <p>Chat, answer today's question together, or start one of 18 games for two.</p>
            </li>
            <li>
              <b>Leave or meet again</b>
              <p>Leave whenever you like. If you both choose Meet again, you can invite each other back later.</p>
            </li>
          </ol>
        </Section>
        <Section h="What stays on your device">
          <div className="kept">
            <div className="card mist">
              <h3>Kept in this browser only</h3>
              <div className="chips">
                <A className="chip" href="/passport">Passport</A>
                <A className="chip" href="/contacts">Contacts</A>
                <A className="chip" href="/settings">Settings</A>
              </div>
              <p className="muted small">Open one to see or clear what it holds.</p>
            </div>
            <div className="card mist">
              <h3>Never stored on the server</h3>
              <div className="chips">
                <span className="chip static">Your messages</span>
              </div>
              <p className="muted small">They are end-to-end encrypted: locked in your browser, opened only in your partner's. The server passes them along unread and keeps nothing.</p>
            </div>
          </div>
        </Section>
        <div className="row">
          <A className="btn primary" href="/chat">Start chatting</A>
          <A className="btn" href="/games">See the 18 games</A>
        </div>
      </>
    ),
  },
  rules: {
    title: "Rules",
    lede: "Short and simple. Breaking them ends chats and can restrict a device.",
    body: (
      <>
        <ul>
          <li>You must be 18 or older.</li>
          <li>Talk about anything you both want. The chat is yours: it is end-to-end encrypted, so nobody at 2UP can read it.</li>
          <li>No promotion. Links and wallet addresses are blocked automatically.</li>
          <li>Nothing involving minors, ever.</li>
          <li>No threats or harassment. If someone won't stop, use Next, Block or Report.</li>
        </ul>
        <p>See something wrong? Use Report in the chat. You'll get a case number to follow the review.</p>
      </>
    ),
  },
  safety: {
    title: "Safety",
    lede: "Tools to keep chats friendly, and what happens when you use them.",
    body: (
      <>
        <Section h="In every chat">
          <ul>
            <li><b>Next</b> or <b>Leave</b> ends the chat at once. Esc twice moves on.</li>
            <li><b>Block</b> ends the chat, and your two browsers are never matched again.</li>
            <li><b>Report</b> ends the chat, blocks the person and opens a case. You choose up to five of their messages to include. Only those are unlocked for the moderator, and each one is sealed so it can't be faked.</li>
          </ul>
        </Section>
        <Section h="Before anything is sent">
          <p>Links, wallet addresses and spam are held back and never reach your partner. The check runs in your browser, before a message is locked, and again in your partner's. If you share a handle or number, you'll see a reminder that it can't be taken back.</p>
        </Section>
        <Section h="After a report">
          <p>Your case number opens a page that shows the review status. If a decision affects you, you can appeal once from that page.</p>
        </Section>
      </>
    ),
  },
  privacy: {
    title: "Privacy",
    lede: "We keep as little as possible.",
    body: (
      <>
        <ul>
          <li><b>Messages</b>, and the words you type inside games, are end-to-end encrypted. Your browser locks each one with a key only you and your partner hold; the server passes it along without being able to read it, and stores nothing. A report unlocks and keeps only the messages you choose to attach. The safety code shown in the chat is the same on both screens when nobody sits in between.</li>
          <li><b>Session</b>: a cookie and a random browser key keep you signed in for up to a day and let blocks and limits work. They aren't linked to your name, email or phone.</li>
          <li><b>Country</b> is shown to your partner only if you say yes.</li>
          <li><b>Network address</b>: used to limit abuse. The chat keeps only a scrambled form of it, and only while a device is restricted. Web server logs are deleted after 14 days.</li>
          <li><b>Answers and ratings</b>: your answer to today's question and the rating you give a chat are saved against the random browser key, so each browser counts once.</li>
          <li><b>Meet again</b> uses a secret made in your browser; the server sees only a scrambled version of it.</li>
          <li><b>Passport, contacts and settings</b> stay in this browser. Clear them from their pages at any time.</li>
          <li><b>Contact form</b>: your message and optional email are kept to answer you.</li>
        </ul>
      </>
    ),
  },
  terms: {
    title: "Terms",
    lede: "By using 2UP you agree to these terms.",
    body: (
      <>
        <ul>
          <li>You're 18 or older and follow the <A href="/rules">rules</A>.</li>
          <li>You're responsible for what you send. We may end chats and restrict devices that break the rules.</li>
          <li>The service is free and offered as is. Features may change.</li>
          <li>The community token is separate from the chat. Chatting and every game stay free for everyone.</li>
          <li>Questions or legal requests: use the <A href="/contact">contact form</A>.</li>
        </ul>
      </>
    ),
  },
} satisfies Record<string, { title: string; lede: string; body: ReactNode }>

export function InfoPage({ kind }: { kind: keyof typeof INFO_PAGES }) {
  const p = INFO_PAGES[kind]
  return (
    <section className={`page prose info info-${kind}`}>
      <header className="info-side">
        <h1>{p.title}</h1>
        <p className="lede">{p.lede}</p>
        <nav className="info-menu" aria-label="Information pages">
          {(Object.keys(INFO_PAGES) as (keyof typeof INFO_PAGES)[]).map((k) => (
            <A key={k} href={`/${k}`} aria-current={k === kind ? "page" : undefined}>{INFO_PAGES[k].title}</A>
          ))}
          <A href="/status">Status</A>
          <A href="/contact">Contact</A>
        </nav>
      </header>
      <div className="info-body">{p.body}</div>
    </section>
  )
}
