// The popup's small drawn parts, as the app draws them (apps/desktop/src/
// components): the lock mark, an item's tile, a code's time pill, and a
// line that fades at its end instead of taking an ellipsis.

import type { ReactNode } from "react"

import { Icon, cn } from "@unicron/ui"

import { letterOf, tintOf } from "../shared/tile"

/** Lockdown's mark: the lock on the accent. */
export function LockMark() {
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary-fill text-primary-on-fill">
      <Icon name="locked" size={12} />
    </span>
  )
}

/** Written out so Tailwind finds each. */
const TINTS = [
  "bg-[color-mix(in_oklab,var(--swatch-07)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-07)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-08)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-08)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-09)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-09)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-10)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-10)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-11)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-11)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-12)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-12)_70%,var(--text-body))]",
]

const GLYPHS: Record<string, "timer" | "email" | "wallet" | "identification" | "document" | "credentials"> = {
  timer: "timer",
  alias: "email",
  card: "wallet",
  identity: "identification",
  note: "document",
}

/** An item's tile: a login, a passkey or a code by its letter, anything else by its glyph. Decoration: the title says what it is. */
export function Tile({ title, kind = "login" }: { title: string; kind?: string }) {
  const letter = kind === "login" || kind === "passkey" || kind === "code" ? letterOf(title) : ""
  return (
    <span
      data-slot="item-tile"
      aria-hidden="true"
      className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg type-ui-emphasis select-none", letter ? TINTS[tintOf(title)] : "text-text-secondary")}
    >
      {letter ? <span className="before:content-[attr(data-letter)]" data-letter={letter} /> : <Icon name={GLYPHS[kind] ?? "credentials"} />}
    </span>
  )
}

/** One line of text that fades out at its end when it is too long. */
export function FadeText({ children }: { children: ReactNode }) {
  return <span className="block overflow-hidden pe-4 whitespace-nowrap [mask-image:linear-gradient(to_right,black_calc(100%-1rem),transparent)]">{children}</span>
}

/** From here to the end the pill turns amber. */
const EXPIRING_S = 5

/** The time a one-time code has left: a ring that empties and the seconds in two digits. */
export function TimePill({ left, period }: { left: number; period: number }) {
  const secs = Math.max(0, Math.ceil(left))
  const share = Math.min(1, secs / Math.max(1, period))
  return (
    <span role="timer" aria-label={`${secs} ${secs === 1 ? "second" : "seconds"} left`} className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-selected ps-1.5 pe-2 text-text-secondary">
      <svg aria-hidden="true" viewBox="0 0 14 14" className="size-3.5 -rotate-90" fill="none" strokeWidth="2">
        <circle cx="7" cy="7" r="5.5" className="stroke-line-strong" />
        <circle
          cx="7"
          cy="7"
          r="5.5"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - share * 100}
          strokeLinecap="round"
          className={cn("transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none", secs <= EXPIRING_S ? "stroke-needs-you-fill" : "stroke-current")}
        />
      </svg>
      <span aria-hidden="true" className="font-mono text-xs leading-4 font-medium tabular-nums">
        {String(secs).padStart(2, "0")}
      </span>
    </span>
  )
}
