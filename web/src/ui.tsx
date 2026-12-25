import { type AnchorHTMLAttributes, type ReactNode, useEffect, useRef, useSyncExternalStore } from "react"

import { type Boot, type Store, store } from "./api.ts"

/* ── app state (memory only) ───────────────────────────────────── */

export interface AppState {
  boot: Boot | null
  toast: { text: string; at: number } | null
  /** The start sheet is open over the current page. */
  startOpen: boolean
  /** When Start was pressed; /chat goes straight on to the gate or search shortly after. */
  startGo: number
}
export const app = store<AppState>(null, () => ({ boot: null, toast: null, startOpen: false, startGo: 0 }))

export function useStore<T extends object>(s: Store<T>): T {
  return useSyncExternalStore(s.subscribe, s.get)
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string) {
  app.set({ toast: { text, at: Date.now() } })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => app.set({ toast: null }), 4000)
}

/** A session is usable when it lasts at least another minute. */
export const hasSession = () => {
  const s = app.get().boot?.session
  return Boolean(s && s.exp > Date.now() + 60_000)
}

/* ── router ────────────────────────────────────────────────────── */

const subs = new Set<() => void>()
export function go(path: string, replace = false) {
  if (path !== location.pathname + location.search) history[replace ? "replaceState" : "pushState"](null, "", path)
  subs.forEach((s) => s())
  window.scrollTo(0, 0)
}
window.addEventListener("popstate", () => subs.forEach((s) => s()))
export function usePath() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => location.pathname,
  )
}

export function A(props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      onClick={(e) => {
        props.onClick?.(e)
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || props.target || /^https?:/.test(props.href)) return
        e.preventDefault()
        go(props.href)
      }}
    />
  )
}

/** Opens the start sheet (intent, interests, region) over whatever page is showing. */
export const openStart = () => app.set({ startOpen: true })

/* ── overlays ──────────────────────────────────────────────────── */

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener("keydown", k, true)
    return () => {
      window.removeEventListener("keydown", k, true)
      prev?.focus?.()
    }
  }, [])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card dialog ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="btn small ghost" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Toast() {
  const { toast: t } = useStore(app)
  if (!t) return null
  return (
    <div className="toast card mist" role="status" key={t.at}>
      {t.text}
    </div>
  )
}

/* ── Turnstile human check ─────────────────────────────────────── */

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void }
  }
}

let turnstileScript: Promise<void> | null = null
function loadTurnstile() {
  turnstileScript ??= new Promise((res, rej) => {
    const s = document.createElement("script")
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
    s.async = true
    s.onload = () => res()
    s.onerror = () => rej(new Error("turnstile"))
    document.head.appendChild(s)
  })
  return turnstileScript
}

/** Renders the widget. `resetKey` changes force a fresh token after a failed submit. */
export function Turnstile({ siteKey, onToken, resetKey = 0 }: { siteKey: string; onToken: (t: string | null) => void; resetKey?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useRef<string | null>(null)
  useEffect(() => {
    let live = true
    loadTurnstile()
      .then(() => {
        if (!live || !ref.current || !window.turnstile || id.current) return
        id.current = window.turnstile.render(ref.current, { sitekey: siteKey, callback: (t: string) => onToken(t), "expired-callback": () => onToken(null) })
      })
      .catch(() => onToken(null))
    return () => {
      live = false
    }
  }, [siteKey])
  useEffect(() => {
    if (resetKey && id.current) {
      window.turnstile?.reset(id.current)
      onToken(null)
    }
  }, [resetKey])
  return <div className="turnstile" ref={ref} />
}
