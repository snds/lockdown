import type { Finding, ItemSummary, SecurityReport } from "@/core/types"
import { soonestFirst } from "@/features/organization/expiry"
import { dayWithYear, shortDate } from "@/lib/format"

/**
 * How serious something in Health is (Sean, the approved Foundations board):
 * `minor` a tidy-up, `important` not urgent, `concerning` check soon,
 * `urgent` act now. The badge takes the worst one's colour.
 */
export type Level = "minor" | "important" | "concerning" | "urgent"
export const LEVELS: readonly Level[] = ["minor", "important", "concerning", "urgent"]
/** The level in words: a dot never says it by colour alone. */
export const LEVEL_WORDS: Record<Level, string> = { minor: "Minor", important: "Important", concerning: "Concerning", urgent: "Urgent" }

/** One thing that needs the person: a finding, or an item that waits on a decision. */
export interface Need {
  id: string
  level: Level
  title: string
  detail: string
  finding?: Finding
  item?: ItemSummary
}

/** One row of "When you have time": the findings of a kind, or the items that expire. */
export interface Later {
  key: "reused" | "missing_2fa" | "weak" | "other" | "expiring"
  level: Level
  title: string
  detail: string
  findings: Finding[]
  items: ItemSummary[]
}

/** The mark on the way into Health: how many, how serious, and the words for a screen reader. */
export interface HealthMark {
  count: number
  level: Level
  label: string
}

export interface Health {
  needs: Need[]
  later: Later[]
  mark: HealthMark | null
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
/** A count that opens a sentence: a word up to nine, then digits. */
export const countWord = (n: number): string => WORDS[n] ?? n.toLocaleString("en-US")
const sentence = (n: number, one: string, many: string) => `${countWord(n)} ${n === 1 ? one : many}`

/** "Parcelpost's", "Tern Airlines'". */
const whose = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`)

/** What belongs under "When you have time" rather than asking now. */
const canWait = (f: Finding) => f.severity !== "urgent" && (f.kind === "reused" || f.severity === "suggested")

const levelOf = (f: Finding): Level => (f.severity === "urgent" ? "urgent" : canWait(f) ? "minor" : "concerning")

/** A finding in the board's words; a kind this build doesn't know keeps the core's. */
function needOf(f: Finding): Need {
  const base = { id: f.id, level: levelOf(f), finding: f }
  const name = f.item_title
  if (name && f.kind === "breached") return { ...base, title: `${whose(name)} password was in a breach`, detail: "Someone could already be using it. Change it on the site, then save the new one here." }
  if (name && f.kind === "weak") return { ...base, title: `${whose(name)} password is easy to guess`, detail: "Change it on the site, then save the new one here." }
  if (name && f.kind === "lookalike") return { ...base, title: `${whose(name)} site looks like another one`, detail: f.detail }
  if (f.kind === "new_sign_in") return { ...base, title: f.at ? `${f.title}, ${shortDate(f.at)}` : f.title, detail: f.detail }
  // The core writes a breach's day as `2026-08-14`.
  return { ...base, title: f.title, detail: f.detail.replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (_, y, m, d) => dayWithYear(Number(y), Number(m), Number(d))) }
}

/** An item in Needs attention that waits on more than its expiry date. */
function needOfItem(r: ItemSummary): Need | null {
  const base = { id: `item:${r.id}`, item: r }
  if (r.conflict_copy) return { ...base, level: "important", title: `${r.title.replace(/ \(conflict copy.*\)$/, "")} has two versions`, detail: "It was changed in two places. Keep the one that's right." }
  if (r.warnings.includes("signed-in-elsewhere")) return { ...base, level: "concerning", title: `You may still be signed in to ${r.title} elsewhere`, detail: "You signed in on a computer that isn't yours. Sign out there." }
  if (r.warnings.includes("passkey-hidden-by-site")) return { ...base, level: "important", title: `${r.title} no longer takes your passkey`, detail: "The site said so, and Lockdown hid it. Delete it, or bring it back." }
  if (r.warnings.includes("issuer-equals-login")) return { ...base, level: "concerning", title: `${whose(r.title)} code is for Lockdown itself`, detail: "Locked out, you couldn't reach it. Keep it in another app." }
  return r.warnings.length > 0 ? { ...base, level: "important", title: `${r.title} needs a look`, detail: "" } : null
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** "Bluefin Visa in November", "Passport expired". */
function expires(r: ItemSummary): string {
  if ((r.expires_in_days ?? 0) < 0) return `${r.title} has expired`
  const month = MONTHS[Number(r.expires_at?.slice(5, 7)) - 1]
  return month ? `${r.title} in ${month}` : r.title
}

function laterOf(findings: Finding[], expiring: ItemSummary[]): Later[] {
  const of = (key: Later["key"], list: Finding[], title: string, detail: string): Later[] => (list.length > 0 ? [{ key, level: "minor", title, detail, findings: list, items: [] }] : [])
  const kind = (k: Finding["kind"]) => findings.filter((f) => f.kind === k)
  const [reused, second, weak] = [kind("reused"), kind("missing_2fa"), kind("weak")]
  const other = findings.filter((f) => !["reused", "missing_2fa", "weak"].includes(f.kind))
  const cards = expiring.every((r) => r.kind === "card")
  const what: [string, string] = cards ? ["card expires soon", "cards expire soon"] : ["item expires soon", "items expire soon"]
  const named = expiring.slice(0, 2).map(expires).join(", ")
  return [
    ...of("reused", reused, sentence(reused.length, "login shares its password with another", "logins share a password with another"), "If one site leaks, the others are open too."),
    ...of("weak", weak, sentence(weak.length, "password could be stronger", "passwords could be stronger"), "Lockdown can make a new one."),
    ...of("missing_2fa", second, sentence(second.length, "login could use a second step", "logins could use a second step"), "Then a stolen password isn't enough."),
    ...of("other", other, sentence(other.length, "more thing to look at", "more things to look at"), other.map((f) => f.item_title ?? f.title).join(", ")),
    ...(expiring.length > 0
      ? [{ key: "expiring" as const, level: "important" as const, title: sentence(expiring.length, ...what), detail: expiring.length > 2 ? `${named}, and ${(expiring.length - 2).toLocaleString("en-US")} more.` : `${named}.`, findings: [], items: expiring }]
      : []),
  ]
}

const worst = (levels: Level[]): Level => LEVELS[Math.max(...levels.map((l) => LEVELS.indexOf(l)))] ?? "minor"

/**
 * What Health has to say, read once for the page and for the marks that lead
 * to it, so they never disagree (D1059): what needs the person, one row
 * each, worst first; what can wait, one row a kind. The mark counts what
 * needs the person; with nothing there, the rows that can wait.
 */
export function readHealth(report: SecurityReport | null, rows: readonly ItemSummary[]): Health {
  const findings = report?.findings ?? []
  const needs = [
    ...findings.filter((f) => !canWait(f)).map(needOf),
    ...rows.filter((r) => r.views.includes("attention")).flatMap((r) => needOfItem(r) ?? []),
  ].sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level))
  const later = laterOf(findings.filter(canWait), soonestFirst(rows.filter((r) => r.views.includes("expiring"))))
  const from = needs.length > 0 ? needs : later
  if (from.length === 0) return { needs, later, mark: null }
  const level = worst(from.map((x) => x.level))
  const serious = needs.filter((n) => n.level === "urgent").length
  const label = needs.length > 0 ? `${needs.length} ${needs.length === 1 ? "needs" : "need"} you${serious ? `, ${serious} urgent` : ""}` : `${later.length} for when you have time`
  return { needs, later, mark: { count: from.length, level, label } }
}

/** The page's line under its name: "Two things need you." */
export function healthWords({ needs, later }: Health): string {
  if (needs.length > 0) return sentence(needs.length, "thing needs you.", "things need you.")
  return later.length > 0 ? "Nothing needs you now." : "All clear."
}

/** Every finding in the page's order, for what opens next. */
export const inOrder = ({ needs, later }: Health): Finding[] => [...needs.flatMap((n) => n.finding ?? []), ...later.flatMap((l) => l.findings)]
