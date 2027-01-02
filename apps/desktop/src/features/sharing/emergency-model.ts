import { useSyncExternalStore } from "react"

import { clockTime, fullDate } from "@/lib/format"

import type { EmergencyView } from "./sharing-client"

/*
 * Emergency access as the approved boards say it (D1072): a line for each
 * grant, what a request says, and which grant is on screen.
 */

/** `7 days`, `1 day`. */
export const daysWords = (n: number) => `${n} ${n === 1 ? "day" : "days"}`

/** `Nov 20`, as a needs-you title writes a date ahead (brief X3 row 4). */
export function monthDay(secs: number): string {
  return new Date(secs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/** `Jan 8 at 15:20`. */
export const dayAndTime = (secs: number): string => `${fullDate(secs)} at ${clockTime(secs)}`

/** `Personal`, `Personal and Family`, `Personal, Family and Work`. */
export function vaultNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "Your vaults"
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

/**
 * The grants a list shows: what still stands, and someone who said no until
 * they are asked again. One that either side ended is over.
 */
export function shownGrants(grants: EmergencyView[], mine: boolean): EmergencyView[] {
  const stands = (g: EmergencyView) => g.state !== "declined" && g.state !== "revoked"
  const side = grants.filter((g) => g.mine === mine)
  return side.filter((g, i) => stands(g) || (mine && g.state === "declined" && !side.some((o, j) => o.other === g.other && (stands(o) || (o.state === "declined" && j > i)))))
}

/** The line under someone who can ask for your vaults. */
export function contactLine(g: EmergencyView): string {
  switch (g.state) {
    case "invited":
      return "Hasn't answered yet"
    case "requested":
      return `Asked to open your vaults${g.release_at ? `. They open ${dayAndTime(g.release_at)}` : ""}`
    case "ready":
      return "Can open your vaults now"
    case "released":
      return "Opened your vaults"
    case "declined":
      return "Said no, or stepped down"
    default:
      return `${vaultNames(g.vaults)}. You get ${daysWords(g.wait_days)} to stop it`
  }
}

/** The line under someone whose vaults you can ask for. */
export function theirLine(g: EmergencyView): string {
  switch (g.state) {
    case "invited":
      return `You could ask for their vaults. They'd get ${daysWords(g.wait_days)} to stop it`
    case "requested":
      return g.release_at ? `Opens ${dayAndTime(g.release_at)}` : "You asked"
    case "ready":
      return "Ready to open"
    case "released":
      return "Open to you"
    default:
      return `They get ${daysWords(g.wait_days)} to stop it`
  }
}

/** Someone asked for your vaults, and you can still stop it: the wait runs, or ran out with nothing opened yet. */
export const asksForYours = (g: EmergencyView) => g.mine && (g.state === "requested" || g.state === "ready")

/** You asked for someone's vaults and can open them now. */
export const readyForYou = (g: EmergencyView) => !g.mine && g.state === "ready"

/** What a request says: `title` is the phone strip's short line, `hint` what happens if nobody stops it. */
export function requestWords(g: EmergencyView): { title: string; line: string; hint: string } {
  if (g.state === "ready") return { title: "Emergency access", line: `${g.other} can open your vaults now`, hint: `The ${daysWords(g.wait_days)} ran out. You can still stop it.` }
  const opens = g.vaults.length === 1 ? "opens" : "open"
  return {
    title: g.release_at ? `Opens ${dayAndTime(g.release_at)}` : "Emergency access",
    line: `${g.other} asked to open your vaults`,
    hint: `${vaultNames(g.vaults)} ${opens} to them ${g.release_at ? `on ${dayAndTime(g.release_at)}` : "after the wait"}, unless you stop it.`,
  }
}

/** The toast once a request is stopped. */
export const stoppedWords = (g: EmergencyView) => `Stopped. ${g.other} can ask again later`

/** What stays out of emergency access, of the protected items in the vaults picked; null when there are none. */
export function stayOutLine(all: number, included: number): string | null {
  if (all === 0) return null
  const out = all - included
  if (out === 0) return all === 1 ? "1 protected item is included" : `${all} protected items are included`
  return out === 1 ? "1 protected item stays out" : `${out} protected items stay out`
}

// --- which grant is open, and which one a REVIEW asked for ------------------------

let shown: string | null = null
let wanted: string | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** The Emergency tab says which grant's detail is on screen now (null: none). */
export function setShownGrant(id: string | null) {
  if (shown === id) return
  shown = id
  changed()
}

/** The grant whose detail is on screen. */
export function useShownGrant(): string | null {
  return useSyncExternalStore(subscribe, () => shown, () => shown)
}

/** A REVIEW from somewhere else: the Emergency tab opens this grant when it shows. */
export function wantGrant(id: string | null) {
  if (wanted === id) return
  wanted = id
  changed()
}

/** The grant a REVIEW asked for and the tab has not opened yet. */
export function useWantedGrant(): string | null {
  return useSyncExternalStore(subscribe, () => wanted, () => wanted)
}
