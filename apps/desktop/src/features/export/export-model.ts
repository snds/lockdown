import type { ExportPreview } from "@/core/types"

/** What a person picks first (D1070). */
export type ExportKind = "backup" | "keepass" | "other"

export const EXPORT_KINDS: { id: ExportKind; label: string; detail: string }[] = [
  { id: "backup", label: "Lockdown backup", detail: "Everything, with attachments and history" },
  { id: "keepass", label: "KeePass file", detail: "Opens in KeePass and apps like it" },
  { id: "other", label: "File for another app", detail: "Not protected by a password" },
]

/** The files another app can read, none of them locked. */
export const PLAIN_FORMATS: { id: "csv" | "cxf" | "lockdown"; label: string; detail: string }[] = [
  { id: "csv", label: "CSV", detail: "Most apps take this one" },
  { id: "cxf", label: "CXF", detail: "Newer apps take it, and it holds more than logins" },
  { id: "lockdown", label: "Readable Lockdown file", detail: "Everything, as text you can read" },
]

/** The shortest password the dialog takes for a locked file. */
export const MIN_PASSWORD = 8

/** Checks the two password boxes Backups asks with; `null` when they're fine. */
export function passwordProblem(first: string, second: string): string | null {
  if (first.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (first !== second) return "The two passwords don't match."
  return null
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What the file will carry, in one line: "40 items, 4 attachments". */
export function carriesLine(p: ExportPreview): string {
  const parts = [p.format === "csv" ? plural(p.items, "login") : plural(p.items, "item")]
  if (p.attachments) parts.push(plural(p.attachments, "attachment"))
  if (p.crown_jewels_included) parts.push(`${p.crown_jewels_included} protected`)
  return parts.join(", ")
}

/** The protected items that stay out (D121), or `null`. */
export function leftOutLine(p: ExportPreview): string | null {
  const n = p.crown_jewels_left_out
  return n ? `${plural(n, "protected item")} ${n === 1 ? "stays" : "stay"} out` : null
}

/** The folder a saved file is in, for the toast "Saved to {folder}" (brief T7). */
export function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
  return cut > 0 ? path.slice(0, cut) : path
}
