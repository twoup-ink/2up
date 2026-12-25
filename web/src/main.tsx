import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"

import { scheduleReminder } from "./remind.ts"
import { api, type Boot, contacts, liveContacts, passport, pollInbox, prefs } from "./api.ts"
import { ChatFlow, StartSheet } from "./chat.tsx"
import { CommunityPage } from "./community.tsx"
import { Landing } from "./landing.tsx"
import { CasePage, ContactPage, ContactsPage, GamesPage, InfoPage, INFO_PAGES, PassportPage, SettingsPage, StatusPage } from "./pages.tsx"
import { Frame, type FrameProps } from "./shell.tsx"
import { A, app, go, openStart, Toast, toast, usePath, useStore } from "./ui.tsx"
import "./style.css"
import "./app.css"

type Status = FrameProps["status"]

/* ── boot: bootstrap (retried until it answers), status, stats ── */

function useBoot() {
  const [done, setDone] = useState({ boot: false, status: false, stats: false })
  const [status, setStatus] = useState<Status>(null)
  const [online, setOnline] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    const loadBoot = () =>
      api<Boot>("/v1/bootstrap")
        .then((b) => {
          if (!live) return
          if (!prefs.get().regionChosen && b.suggestedRegion) prefs.set({ region: b.suggestedRegion })
          app.set({ boot: b })
          setDone((d) => ({ ...d, boot: true }))
        })
        .catch(() => live && setTimeout(loadBoot, 3000))
    loadBoot()

    const loadStatus = () =>
      api<{ checks: Record<string, boolean> }>("/v1/status")
        .then((s) => {
          const v = Object.values(s.checks)
          setStatus(v.every(Boolean) ? "ok" : "degraded")
        })
        .catch(() => setStatus("down"))
        .finally(() => live && setDone((d) => ({ ...d, status: true })))
    loadStatus()

    const loadStats = () =>
      api<{ visible: boolean; count: number }>("/v1/stats")
        .then((s) => live && setOnline(s.visible ? s.count : null))
        .catch(() => {})
        .finally(() => live && setDone((d) => ({ ...d, stats: true })))
    loadStats()

    const t1 = setInterval(loadStats, 30_000)
    const t2 = setInterval(loadStatus, 60_000)
    return () => {
      live = false
      clearInterval(t1)
      clearInterval(t2)
    }
  }, [])

  const boot = done.boot ? 1 : 0.15 + (done.status ? 0.35 : 0) + (done.stats ? 0.35 : 0)
  return { boot, status, online }
}

/* ── meet-again inbox in the background ───────────────────────── */

const seenInvites = new Set<string>()
function useInboxPolling(path: string) {
  useEffect(() => {
    if (path === "/contacts") return
    const run = () => {
      if (document.visibilityState !== "visible" || !contacts.get().items.length) return
      pollInbox((item, inv) => {
        scheduleReminder(item, inv)
        const name = item.nickname || (item.kind === "contact" ? "A contact" : "Someone you met")
        if (!inv.fromMe && inv.state === "pending" && !seenInvites.has(inv.inviteId)) {
          seenInvites.add(inv.inviteId)
          toast(`${name} wants to chat again. Open Contacts to answer.`)
        }
        if (inv.fromMe && inv.state === "accepted" && inv.roomId && !seenInvites.has(`acc${inv.inviteId}`)) {
          seenInvites.add(`acc${inv.inviteId}`)
          api<{ roomId: string | null }>("/v1/active-room")
            .then((r) => {
              if (r.roomId === inv.roomId && location.pathname !== "/chat") go("/chat")
            })
            .catch(() => {})
        }
      })
    }
    const first = setTimeout(run, 2000)
    const t = setInterval(run, 30_000)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [path])
}

/* ── routes ────────────────────────────────────────────────────── */

const CASE_RE = /^\/case\/([A-Za-z0-9_-]{10,40})$/

function Route({ path, needsBoot }: { path: string; needsBoot: boolean }) {
  if (needsBoot) return <section className="page center"><p className="muted pixel">Loading…</p></section>
  if (path === "/chat") return <ChatFlow />
  if (path === "/games") return <GamesPage />
  if (path === "/passport") return <PassportPage />
  if (path === "/contacts") return <ContactsPage />
  if (path === "/status") return <StatusPage />
  if (path === "/settings") return <SettingsPage />
  if (path === "/contact") return <ContactPage />
  if (path === "/community" || path === "/holders") return <CommunityPage />
  const c = CASE_RE.exec(path)
  if (c) return <CasePage receipt={c[1]} />
  const info = path.slice(1)
  if (info in INFO_PAGES) return <InfoPage kind={info as keyof typeof INFO_PAGES} />
  return (
    <section className="page narrow">
      <h1>Page not found</h1>
      <p className="lede">That address doesn't lead anywhere.</p>
      <A className="btn" href="/">Go home</A>
    </section>
  )
}

function Root() {
  const path = usePath()
  const { boot: bootData, startOpen } = useStore(app)
  const { boot, status, online } = useBoot()
  useInboxPolling(path)
  const pf = useStore(prefs)
  useEffect(() => {
    document.documentElement.classList.toggle("large-text", pf.largeText)
    document.documentElement.classList.toggle("reduce-motion", pf.reduceMotion)
  }, [pf.largeText, pf.reduceMotion])

  useEffect(() => {
    const titles: Record<string, string> = { "/chat": "Chat", "/games": "Games", "/passport": "Passport", "/contacts": "Contacts", "/status": "Status", "/contact": "Contact", "/community": "Community", "/settings": "Settings" }
    document.title = titles[path] ? `${titles[path]} · 2UP` : "2UP · Anonymous one-to-one chat"
  }, [path])

  const frame = { path, boot, online, status }
  const needsBoot = !bootData && ["/chat", "/contacts"].includes(path)
  return (
    <>
      {path === "/" ? (
        <Frame {...frame} home>
          <Landing onStart={openStart} online={online} />
        </Frame>
      ) : (
        <Frame {...frame}>
          <Route path={path} needsBoot={needsBoot} />
        </Frame>
      )}
      {startOpen && bootData && path !== "/chat" && <StartSheet modal />}
      <Toast />
    </>
  )
}

createRoot(document.getElementById("root")!).render(<Root />)
