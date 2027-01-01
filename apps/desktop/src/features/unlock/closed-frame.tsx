import { useEffect, useRef, type ReactNode } from "react"

import { AppFrame, AppFrameBottomRow, AppFrameFocus, AppLockup, Icon, useAppFrame } from "@unicron/ui"

import type { LockReason } from "@/core/types"
import { isMac } from "@/features/palette/palette-model"
import { countName } from "@/lib/format"

/**
 * Everything that stands before the vault (the First run board; brief F1,
 * W1, W2): the whole app is closed, so no shell is drawn, only Unicron's
 * focus frame holding one card: the lockup, where the person is in a flow
 * (`progress`), the content and one primary. `aside` is a second, smaller
 * card beside it (under it when narrow). A phone draws the column with no
 * card, and `end` is its primary, as a float button in the bottom row.
 *
 * Locked means nothing readable is drawn: nothing in here comes from the
 * vault, and nothing animates in or out (brief 4.0, D107 as changed by Q15).
 */
export function ClosedFrame({ children, end, progress, aside }: { children: ReactNode; end?: ReactNode; progress?: ReactNode; aside?: ReactNode }) {
  return (
    <AppFrame>
      <ClosedColumn progress={progress} aside={aside}>
        {children}
      </ClosedColumn>
      {end ? <AppFrameBottomRow variant="detail" end={end} /> : null}
    </AppFrame>
  )
}

const CARD = "bg-surface-raised rule-box"

function ClosedColumn({ children, progress, aside }: { children: ReactNode; progress?: ReactNode; aside?: ReactNode }) {
  const { phone } = useAppFrame()
  const main = (
    <div data-slot="closed-card" className={`flex min-w-0 flex-col gap-8 ${phone ? "grow" : `${CARD} flex-[999_1_--spacing(110)] rounded-xl p-10`}`}>
      <div data-slot="closed-head" className="flex items-center justify-between gap-4">
        <AppLockup name="Lockdown" mark={<LockMark />} />
        {progress}
      </div>
      {children}
    </div>
  )
  return (
    // The board's widths: 560 for one card, 960 with a second beside it.
    <AppFrameFocus className={phone ? undefined : aside ? "[--c-app-frame-focus:--spacing(240)]" : "[--c-app-frame-focus:--spacing(140)]"}>
      {phone ? (
        <>
          {main}
          {aside}
        </>
      ) : (
        <div className="flex flex-wrap items-start gap-6 px-6">
          {main}
          {aside ? <aside className={`${CARD} min-w-0 flex-[1_1_--spacing(75)] rounded-lg p-5`}>{aside}</aside> : null}
        </div>
      )}
    </AppFrameFocus>
  )
}

/** Lockdown's mark: the lock on the accent, filling whatever square holds it. */
function LockMark() {
  return (
    <span className="flex size-full items-center justify-center bg-primary-fill text-primary-on-fill">
      <Icon name="locked" size={16} />
    </span>
  )
}

interface ClosedHeadingProps {
  /** The mono caps line above the title: where this is and why (`Locked // Idle 05:00`). */
  overline?: ReactNode
  title: string
  /** One sentence under the title. */
  children?: ReactNode
  /**
   * Move focus to the title when it changes: a step of a flow, so a screen
   * reader hears it. Left off where a field takes the focus (unlock).
   */
  focusTitle?: boolean
}

/** The overline, the display title (the screen's one `h1`) and its sentence, left aligned as Desktop / 10 draws them. */
export function ClosedHeading({ overline, title, children, focusTitle = false }: ClosedHeadingProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusTitle) heading.current?.focus()
  }, [focusTitle, title])
  return (
    <div className="flex flex-col gap-4">
      {overline ? <p className="type-overline text-text-label">{overline}</p> : null}
      <h1 ref={heading} tabIndex={-1} className="type-lead text-text-body outline-none">
        {title}
      </h1>
      {children ? <p className="type-body text-text-secondary">{children}</p> : null}
    </div>
  )
}

/**
 * The lock screen's frame (the Unlock board of the approved canvas): one
 * centred card with Lockdown's mark, a greeting and the form. A phone draws
 * the same column with no card. Same rule as `ClosedFrame`: nothing in here
 * comes from the vault.
 */
export function LockedFrame({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <AppFrame>
      <LockedColumn>{children}</LockedColumn>
      {end ? <AppFrameBottomRow variant="detail" end={end} /> : null}
    </AppFrame>
  )
}

function LockedColumn({ children }: { children: ReactNode }) {
  const { phone } = useAppFrame()
  return (
    <AppFrameFocus>
      <div data-slot="locked-card" className={`flex w-full flex-col gap-6 ${phone ? "" : "mx-auto max-w-95 rounded-xl bg-surface-raised p-8 rule-box"}`}>
        <span data-slot="locked-mark" aria-hidden className="flex size-10 shrink-0 items-center justify-center self-center rounded-lg bg-primary-fill text-primary-on-fill">
          <Icon name="locked" size={20} />
        </span>
        {children}
      </div>
    </AppFrameFocus>
  )
}

/** The card's greeting, the screen's one `h1`, and one line under it. */
export function LockedHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="-mt-3 flex flex-col gap-1 text-center">
      <h1 className="type-title text-text-body">{title}</h1>
      {children ? <p className="type-support text-text-secondary break-words">{children}</p> : null}
    </div>
  )
}

/** "this Mac" or "this PC", mid-sentence. */
export const thisComputer = () => (isMac() ? "this Mac" : "this PC")

/**
 * Why it is locked, as one sentence (brief F1, W1): the idle timer that
 * fired when the core reports one, never a made-up time. The desktop and
 * the web vault say it alike.
 */
export function lockedSentence(reason: LockReason | null | undefined, idleSecs: number | null): string {
  if (reason === "idle") {
    if (!idleSecs) return "Locked while you were away."
    return `Locked after ${idleSecs % 60 === 0 ? countName(idleSecs / 60, "minute") : countName(idleSecs, "second")} idle.`
  }
  if (reason === "hidden") return "Locked when you left it."
  if (reason === "sleep") return `Locked when ${thisComputer()} slept.`
  return "Lockdown is locked."
}
