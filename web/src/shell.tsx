import { type MouseEvent, type ReactNode, useEffect, useState } from "react"

import { BRAND } from "./brand.ts"
import { PixelCanvas } from "./pixel/PixelCanvas.tsx"
import { drawBackdrop, drawQuiet } from "./pixel/scenes.ts"
import { HEART } from "./pixel/sprites.ts"

export interface FrameProps {
  children: ReactNode
  /** Current path, for nav state. */
  path: string
  /** Home renders the full scene itself; other pages get the quiet sky behind them. */
  home?: boolean
  /** 0..1 while the app boots, 1 once bootstrap has answered. */
  boot: number
  /** People online, or null when the server keeps it hidden. */
  online: number | null
  /** Result of /v1/status, null before it answers. */
  status: "ok" | "degraded" | "down" | null
}

/** Client-side navigation without importing the router (main.tsx listens to popstate). */
export function navigate(e: MouseEvent<HTMLElement> | null, href: string) {
  if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)) return
  e?.preventDefault()
  if (href !== location.pathname) history.pushState(null, "", href)
  window.dispatchEvent(new PopStateEvent("popstate"))
  window.scrollTo(0, 0)
}

function Link({ href, children, className, label, current }: { href: string; children: ReactNode; className?: string; label?: string; current?: boolean }) {
  return (
    <a href={href} className={className} aria-label={label} aria-current={current ? "page" : undefined} onClick={(e) => navigate(e, href)}>
      {children}
    </a>
  )
}

export function Heart({ full }: { full: boolean }) {
  return (
    <svg className="heart" viewBox="0 0 7 6" shapeRendering="crispEdges" aria-hidden="true">
      {HEART.flatMap((row, y) =>
        [...row].map((ch, x) => (ch === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={ch === "K" ? "#1f2a5a" : full ? "#f08aa8" : "#f3e9f6"} />)),
      )}
    </svg>
  )
}

const SEGMENTS = 20

function Boot({ boot, online }: { boot: number; online: number | null }) {
  const ready = boot >= 1
  // the bar fills block by block, the way a cartridge loads
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const target = Math.round(boot * SEGMENTS)
    if (shown >= target) return
    const t = setTimeout(() => setShown((n) => n + 1), 28)
    return () => clearTimeout(t)
  }, [boot, shown])
  const done = ready && shown >= SEGMENTS

  return (
    <header className="boot">
      <button
        type="button"
        className="boot-bar"
        style={{ ["--seg" as string]: SEGMENTS }}
        aria-label={done ? "Back to the top" : "Loading"}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <i key={i} className={i < shown ? "on" : undefined} />
        ))}
      </button>
      {done ? (
        <a href="/chat" className="boot-label" onClick={(e) => navigate(e, "/chat")}>
          PRESS START
          {online !== null && <small>{online} ONLINE</small>}
        </a>
      ) : (
        <span className="boot-label" role="status">
          LOADING...
        </span>
      )}
    </header>
  )
}

/** Top navigation of the inner pages. The home page has none: its own buttons lead everywhere. */
/** The logo and name at the left of the top bar on inner pages. Goes home. */
export function Wordmark() {
  return (
    <a href="/" className="wordmark" aria-label={`${BRAND.name}, home`} onClick={(e) => navigate(e, "/")}>
      <img src="/favicon.svg" alt="" width="28" height="28" />
      <span>{BRAND.name}</span>
    </a>
  )
}

export function Hud({ path }: { path: string }) {
  if (path === "/") return null
  return (
    <div className="hud">
      <Wordmark />
      <nav className="hud-nav" aria-label="Main">
        <Link href="/chat" current={path === "/chat"}>
          CHAT
        </Link>
        <Link href="/games" current={path === "/games"}>
          GAMES
        </Link>
        <Link href="/contacts" current={path === "/contacts"}>
          CONTACTS
        </Link>
      </nav>
    </div>
  )
}

const STATUS_TEXT = { ok: "ALL SYSTEMS NORMAL", degraded: "SOME SYSTEMS SLOW", down: "OFFLINE" } as const

export function Frame(p: FrameProps) {
  const year = new Date().getFullYear()
  return (
    <div className="world">
      <div className="world-back">
        <PixelCanvas draw={drawBackdrop} unit={6} />
      </div>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <main id="main" className="canvas" tabIndex={-1}>
        {p.home && <Boot boot={p.boot} online={p.online} />}
        <Hud path={p.path} />
        {p.home ? (
          p.children
        ) : (
          <div className="scene-page">
            <div className="scene-bg">
              <PixelCanvas draw={drawQuiet} />
            </div>
            {p.children}
          </div>
        )}
      </main>
      <footer className="foot">
        <nav aria-label="Explore">
          <Link href="/games" current={p.path === "/games"}>
            GAMES
          </Link>
          <Link href="/passport" current={p.path === "/passport"}>
            PASSPORT
          </Link>
          <Link href="/contacts" current={p.path === "/contacts"}>
            CONTACTS
          </Link>
          <Link href="/community" current={p.path === "/community"}>
            COMMUNITY
          </Link>
          <Link href="/settings" current={p.path === "/settings"}>
            SETTINGS
          </Link>
        </nav>
        <Link href="/status" className="foot-status" current={p.path === "/status"}>
          <span className={`dot ${p.status ?? "wait"}`} aria-hidden="true" /> {p.status ? STATUS_TEXT[p.status] : "CHECKING STATUS"}
        </Link>
      </footer>
      <div className="foot-legal">
        <span>
          © {year} {BRAND.name}
        </span>
        {(
          [
            ["/about", "About"],
            ["/rules", "Rules"],
            ["/safety", "Safety"],
            ["/privacy", "Privacy"],
            ["/terms", "Terms"],
            ["/contact", "Contact"],
          ] as const
        ).map(([href, text]) => (
          <Link key={href} href={href} current={p.path === href}>
            {text}
          </Link>
        ))}
      </div>
    </div>
  )
}
