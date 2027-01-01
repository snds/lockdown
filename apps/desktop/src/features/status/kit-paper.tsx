import { type ReactNode } from "react"

import { QrCode } from "@unicron/ui/security/qr-code"

/** The two values on the kit page (`render_kit` in lockdown-app), as printed. */
export function kitValues(text: string): { secretKey: string | null; recoveryCode: string | null } {
  return { secretKey: kitLine(text, "Secret Key"), recoveryCode: kitLine(text, "Recovery code") }
}

/** One labelled line of the kit page (`Made:  …`). */
function kitLine(text: string, label: string): string | null {
  return text.match(new RegExp(`^${label}:[ \\t]*(\\S.*?)\\s*$`, "m"))?.[1] ?? null
}

/** What the code on the page holds: the core reads the same shape (crates/app/src/kit_text.rs). */
export const kitCode = (secretKey: string, recoveryCode: string) => `lockdown:kit:v1:${secretKey}:${recoveryCode}`

/** The characters a person types, in groups of four, without the printed dashes (the kit reads both). */
const groups = (value: string) => value.replace(/-/g, "").match(/.{1,4}/g) ?? []

/** `Made January 1, 2027 for sam@rivera.example`, or on which computer for a vault with no account. */
function madeLine(text: string): string | null {
  const [, date, device] = kitLine(text, "Made")?.match(/^(\d{4}-\d{2}-\d{2})(?: on (.*))?$/) ?? []
  if (!date) return null
  const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
  const login = kitLine(text, "Login name")
  return `Made ${day}${login ? ` for ${login}` : device ? ` on ${device}` : ""}`
}

/** The page's own words and its other lines: on paper they say what it is for and how to use it. */
function pageWords(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.split("\n").filter((l) => !/^(=+|LOCKDOWN RECOVERY KIT|(Secret Key|Recovery code|Made):.*)$/.test(l.trim())).join("\n").trim())
    .filter(Boolean)
}

/**
 * A page to print, on screen as on paper: black on white in both themes
 * (brief 4.0, "Themes"), as unicron's QrCode draws itself (`light` scopes
 * the roles); the print rules (`[data-print-page]`, app-extension.css) make
 * it pure white and black. It adds no padding.
 */
export function OnPaper({ label, children }: { label: string; children: ReactNode }) {
  return (
    <article aria-label={label} className="light flex flex-col overflow-hidden rounded-lg bg-surface-ground text-text-body rule-box print:rounded-none print:shadow-none">
      {children}
    </article>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="type-ui">{label}</h3>
      <p className="grid grid-cols-[repeat(4,max-content)] gap-x-8 gap-y-1 font-mono text-lg max-sm:gap-x-4 max-sm:text-base">
        {groups(value).map((g, i) => (
          <span key={i}>{g}</span>
        ))}
      </p>
    </div>
  )
}

/**
 * The recovery kit's page (the approved Recovery board, D1071): the Secret
 * Key and the recovery code in groups of four, a code that holds both for a
 * camera, and when it was made. How to use it is added on paper only; on
 * screen the dialog has one job, getting the page somewhere safe.
 */
export function KitPaper({ text }: { text: string }) {
  const { secretKey, recoveryCode } = kitValues(text)
  const made = madeLine(text)
  if (!secretKey || !recoveryCode) return null
  return (
    <OnPaper label="Your recovery kit page">
      <div className="flex flex-col gap-4 p-6 print:p-0">
        <div className="flex items-start justify-between gap-6 max-sm:flex-col">
          <div className="flex min-w-0 flex-col gap-4">
            <h2 className="type-title">Lockdown recovery kit</h2>
            <Line label="Secret Key" value={secretKey} />
            <Line label="Recovery code" value={recoveryCode} />
          </div>
          <QrCode value={kitCode(secretKey, recoveryCode)} label="QR code of this kit, for Lockdown to scan" size={136} quietZone={0} />
        </div>
        {made && <p className="type-caption text-text-secondary">{made}</p>}
        <div hidden className="flex-col gap-3 print:flex">
          {pageWords(text).map((words) => (
            <p key={words} className="type-body whitespace-pre-line">
              {words}
            </p>
          ))}
        </div>
      </div>
    </OnPaper>
  )
}
