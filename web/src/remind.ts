import { type ContactItem, type InboxItem, prefs } from "./api.ts"
import { BRAND } from "./brand.ts"
import { toast } from "./ui.tsx"

/* Reminders for a meet-again time both people agreed on.
   Everything here runs in this browser: a timer while a tab is open, and a calendar file for when it is not. */

type Invite = NonNullable<InboxItem["invitations"]>[number]

const KEY = "2up.reminded"
const SOON_MS = 10 * 60_000
/** Past this, the moment has gone and a reminder would only confuse. */
const LATE_MS = 15 * 60_000

function done(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[])
  } catch {
    return new Set()
  }
}
function markDone(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...done(), id].slice(-60)))
  } catch {}
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
let audio: AudioContext | null = null

function ring() {
  if (!prefs.get().sound) return
  try {
    audio ??= new AudioContext()
    const t = audio.currentTime
    for (const [i, f] of [660, 880, 660, 880].entries()) {
      const o = audio.createOscillator(), g = audio.createGain()
      o.type = "square"
      o.frequency.value = f
      g.gain.setValueAtTime(0, t + i * 0.16)
      g.gain.linearRampToValueAtTime(0.06, t + i * 0.16 + 0.01)
      g.gain.linearRampToValueAtTime(0, t + i * 0.16 + 0.13)
      o.connect(g).connect(audio.destination)
      o.start(t + i * 0.16)
      o.stop(t + i * 0.16 + 0.15)
    }
  } catch {}
}

function fire(id: string, text: string) {
  timers.delete(id)
  if (done().has(id)) return
  markDone(id)
  toast(text)
  ring()
  if (document.hidden) {
    const title = document.title
    document.title = `• ${text}`
    document.addEventListener("visibilitychange", () => (document.title = title), { once: true })
    try {
      if ("Notification" in window && Notification.permission === "granted") new Notification(BRAND.name, { body: text, tag: id })
    } catch {}
  }
}

export const contactName = (c: ContactItem) => c.nickname || (c.kind === "contact" ? "Your contact" : "Someone you met")

/** Sets this tab's reminders for an agreed time: ten minutes before, and at the time itself. */
export function scheduleReminder(item: ContactItem, inv: Invite) {
  if (inv.state !== "agreed" || !inv.windowStart) return
  const start = inv.windowStart
  const now = Date.now()
  const name = contactName(item)
  const moments: [string, number, string][] = [
    [`${inv.inviteId}:soon`, start - SOON_MS, `Your chat with ${name} starts in 10 minutes.`],
    [`${inv.inviteId}:now`, start, `It's time for your chat with ${name}. Open Contacts and invite them.`],
  ]
  for (const [id, at, text] of moments) {
    if (timers.has(id) || done().has(id)) continue
    if (id.endsWith(":soon") && now >= start) continue
    if (now - at > LATE_MS) continue
    timers.set(id, setTimeout(() => fire(id, text), Math.max(0, at - now)))
  }
}

export const canNotify = () => "Notification" in window
export const notifyState = () => (canNotify() ? Notification.permission : "denied")

/** Asks the browser for permission to show the reminder while this tab is in the background. */
export async function allowNotify(): Promise<boolean> {
  if (!canNotify()) return false
  try {
    return (await Notification.requestPermission()) === "granted"
  } catch {
    return false
  }
}

const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => "\\" + m).replace(/\r?\n/g, " ")

/** A calendar entry for the agreed time, with an alert ten minutes before. Works when the site is closed. */
export function calendarFile(item: ContactItem, inv: Invite): string {
  const start = inv.windowStart ?? Date.now()
  const page = `${location.origin}/contacts`
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${BRAND.name}//Meet again//EN`,
    "BEGIN:VEVENT",
    `UID:${inv.inviteId}@${location.hostname}`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + 30 * 60_000)}`,
    `SUMMARY:${esc(`${BRAND.name} chat with ${contactName(item)}`)}`,
    `DESCRIPTION:${esc(`Open ${page} and press "Invite to chat now".`)}`,
    `URL:${page}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`${BRAND.name} chat in 10 minutes`)}`,
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n")
}

export function downloadCalendar(item: ContactItem, inv: Invite) {
  const url = URL.createObjectURL(new Blob([calendarFile(item, inv)], { type: "text/calendar" }))
  const a = document.createElement("a")
  a.href = url
  a.download = `${BRAND.name.toLowerCase()}-chat.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
