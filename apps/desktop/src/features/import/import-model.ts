import { fullDateTime } from "@/lib/format"
import { isAppError } from "@/core/client"
import type { ImportPreview, ImportReport, KindCount } from "@/core/types"

/** Lets the core tell the format from the file. */
export const AUTO = "auto"

/** Whether a refusal means the file has a password of its own and none (or the wrong one) was given. */
export function passwordAsked(e: unknown): "needed" | "wrong" | null {
  if (!isAppError(e)) return null
  if (/protected with a password/i.test(e.message)) return "needed"
  if (/password didn't open the file/i.test(e.message)) return "wrong"
  return null
}

/** Whether the core couldn't tell which app a file came from, so the person says. */
export const appAsked = (e: unknown): boolean => isAppError(e) && /couldn't tell which app/i.test(e.message)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** How many items the yes brings in: the new ones and those a backup changes. */
export const keeping = (p: ImportPreview): number => p.new + p.updated

/** The app a file came from, when its format names one: "1Password" of "1Password (.1pux)". */
export function appOf(p: ImportPreview): string | null {
  const name = p.format_name.replace(/\s*\([^)]*\)\s*$/, "")
  return /^(an? |another )/i.test(name) ? null : name
}

/** The preview's title (D1070): "Import 24 items from 1Password?", "Restore 2 items?". */
export function previewTitle(p: ImportPreview, restore: boolean): string {
  if (p.total === 0) return "Nothing in this file to import"
  const n = keeping(p)
  if (n === 0) return restore ? "Nothing to restore" : "Nothing new in this file"
  if (restore) return `Restore ${plural(n, "item")}?`
  const app = appOf(p)
  return `Import ${plural(n, "item")}${app ? ` from ${app}` : ""}?`
}

/** The yes: "Import 24 items". */
export const confirmWords = (p: ImportPreview, restore: boolean): string => `${restore ? "Restore" : "Import"} ${plural(keeping(p), "item")}`

/** A kind as a row names it: "Logins" of several, "Login" of one. */
export function kindName(k: KindCount): string {
  if (k.count === 1 || k.name.endsWith("s")) return k.name
  return /[^aeiou]y$/.test(k.name) ? `${k.name.slice(0, -1)}ies` : `${k.name}s`
}

/** The kinds, the largest first. */
export const kindsInOrder = (p: ImportPreview): KindCount[] => [...p.by_kind].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

/** What the file says that the kinds don't, as rows. */
export function factRows(p: ImportPreview): { id: string; title: string; detail: string }[] {
  const out: { id: string; title: string; detail: string }[] = []
  if (p.crown_jewels) out.push({ id: "protected", title: `${p.crown_jewels} will be protected`, detail: "Lockdown always asks before use" })
  if (p.updated) out.push({ id: "updated", title: `${p.updated} changed since the backup`, detail: "The backup's copy comes back; the newer one stays in History" })
  if (p.unchanged) out.push({ id: "unchanged", title: `${p.unchanged} ${p.unchanged === 1 ? "is" : "are"} already here`, detail: p.unchanged === 1 ? "It stays as it is" : "They stay as they are" })
  return out
}

/** The report's title: "24 items are in". */
export function doneTitle(r: ImportReport): string {
  const n = r.imported + r.updated
  return n === 0 ? "Nothing changed" : `${plural(n, "item")} ${n === 1 ? "is" : "are"} in`
}

/** A backup's time as the folder's rows write it, local. */
export const madeAtWords = (secs: number): string => fullDateTime(secs)

/** A restore's overline: `Restore · Nov 13, 09:00`, or `Restore` when the backup's time isn't known. */
export function restoreOverline(madeAt?: number | null): string {
  return madeAt ? `Restore · ${madeAtWords(madeAt)}` : "Restore"
}
