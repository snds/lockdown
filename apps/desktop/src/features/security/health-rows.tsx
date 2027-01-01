import type { ReactNode } from "react"

import { AdaptiveMenuItem, AdaptiveMenuSeparator, Button, Icon, StatusOrb, cn, useAppFrame } from "@unicron/ui"

import type { Finding } from "@/core/types"

import { SkipMenu, fixWords, useFix } from "./finding-actions"
import { LEVEL_WORDS, type Level, type Need } from "./health-model"

/** A heading and its card, and a line under it when there is one. */
export function HealthSection({ id, title, foot, children }: { id: string; title: string; foot?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="type-overline text-text-label">
        {title}
      </h2>
      {children}
      {foot}
    </section>
  )
}

/** The card Health's rows sit in: each edge to edge, a hairline between. */
export function HealthCard({ label, raised = false, children }: { label: string; raised?: boolean; children: ReactNode }) {
  return (
    <ul aria-label={label} className={cn("flex flex-col rounded-xl rule-box *:not-first:rule-t", raised && "bg-surface-raised")}>
      {children}
    </ul>
  )
}

const DOT: Record<Level, string> = {
  minor: "rule-box",
  important: "bg-info-fill",
  concerning: "bg-(--severity-concerning-fill)",
  urgent: "bg-(--severity-urgent-fill)",
}

/** How serious a row is: the badge's colour as a dot, said in words. */
function LevelDot({ level }: { level: Level }) {
  return <span role="img" aria-label={LEVEL_WORDS[level]} className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[level])} />
}

interface NeedRowProps {
  need: Need
  /** The first row's action is the page's one filled button. */
  first: boolean
  busy: boolean
  onOpen: () => void
  onDismiss: (f: Finding, until: number | null) => void
  onOpenItem: (id: string) => void
  onDevices: () => void
  onNotice: (text: string) => void
}

/**
 * One thing that needs the person: what it is and why in a sentence each,
 * the one fix, and ⋯ with the ways to put it off. Its words open it. On a
 * phone the buttons stand under the words.
 */
export function NeedRow({ need: n, first, busy, onOpen, onDismiss, onOpenItem, onDevices, onNotice }: NeedRowProps) {
  const frame = useAppFrame()
  const fix = useFix(n.finding ?? null, { onNotice, onDevices, onOpenItem })
  const words = n.finding && fix ? fixWords(n.finding, fix) : "Review"
  const f = n.finding
  return (
    <li className="flex items-start gap-3 px-4 py-3.5">
      <LevelDot level={n.level} />
      <div className={cn("flex min-w-0 flex-1 gap-3", frame.phone ? "flex-col" : "items-start")}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <button type="button" onClick={onOpen} className="rounded-sm text-left type-body font-medium text-text-body hover:underline">
            {n.title}
          </button>
          {n.detail && <p className="type-ui break-words text-text-secondary">{n.detail}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant={first ? "default" : "secondary"} loading={fix?.busy} onClick={f && fix ? fix.run : onOpen} aria-label={`${words}: ${n.title}`}>
            {words}
          </Button>
          {f && (
            <SkipMenu
              finding={f}
              busy={busy}
              onDismiss={onDismiss}
              title="More for this finding"
              trigger={
                <Button variant="ghost" size="icon" disabled={busy} aria-label={`More: ${n.title}`}>
                  <Icon name="overflow-menu--horizontal" />
                </Button>
              }
            >
              {f.item_id && f.kind !== "lookalike" && (
                <>
                  <AdaptiveMenuSeparator />
                  <AdaptiveMenuItem icon="arrow--right" onSelect={() => f.item_id && onOpenItem(f.item_id)}>
                    Open item
                  </AdaptiveMenuItem>
                </>
              )}
            </SkipMenu>
          )}
        </div>
      </div>
    </li>
  )
}

/** A row that leads on: its words, one line of why, and a chevron. */
export function LinkRow({ title, detail, onClick }: { title: string; detail?: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} aria-label={title} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left hover:bg-state-hover active:bg-state-pressed">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-body text-text-body">{title}</span>
          {detail && <span className="type-caption text-text-label">{detail}</span>}
        </span>
        <span aria-hidden="true" className="inline-flex shrink-0 text-text-label">
          <Icon name="chevron--right" size="sm" />
        </span>
      </button>
    </li>
  )
}

/** Whether a protection stands: a green tick, or an empty ring. The words beside it say the same. */
export function ProtectionMark({ on }: { on: boolean }) {
  return <StatusOrb state={on ? "done" : "queued"} size="xs" tooltip={false} aria-hidden="true" />
}

/** One protection: whether it stands, its name, and how it is. */
export function ProtectionRow({ on, label, value, detail, onClick }: { on: boolean; label: string; value: string; detail?: string; onClick?: () => void }) {
  const inside = (
    <>
      <ProtectionMark on={on} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-ui text-text-body">{label}</span>
        {detail && <span className="type-caption text-text-label">{detail}</span>}
      </span>
      <span className="type-ui shrink-0 text-text-label">{value}</span>
    </>
  )
  const row = "flex w-full items-center gap-2.5 rounded-xl px-4 py-2.5 text-left"
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className={cn(row, "hover:bg-state-hover active:bg-state-pressed")}>
          {inside}
        </button>
      ) : (
        <div className={row}>{inside}</div>
      )}
    </li>
  )
}

/** Where what Health checks is set. */
export function WhatIsChecked({ onSettings }: { onSettings: () => void }) {
  return (
    <p className="type-caption text-text-label">
      What Health checks is in{" "}
      <Button variant="link" size="inline" onClick={onSettings}>
        Settings
      </Button>
      .
    </p>
  )
}
