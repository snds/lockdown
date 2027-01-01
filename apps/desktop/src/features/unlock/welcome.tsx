import { useEffect, useRef, useState, type ReactNode } from "react"

import { Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, useAppFrame } from "@unicron/ui"

import { ClosedFrame } from "./closed-frame"

/**
 * Where a flow of several steps is (the First run board): one bar per part,
 * filled up to this one. A flow of one step, Welcome and the proof show none.
 */
export function StepBar({ step: [n, of] }: { step: [number, number] }) {
  return (
    <div role="img" aria-label={`Part ${n} of ${of}`} className="flex w-24 shrink-0 gap-1">
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={`h-1 flex-1 rounded-round ${i < n ? "bg-primary-fill" : "bg-line-strong"}`} />
      ))}
    </div>
  )
}

/**
 * The frame every screen before the vault draws in (brief F2, F3, F4;
 * cross-app decisions §4): one card with the lockup at its top and the
 * step bar at the end of the lockup's row. The
 * first run, joining, the migration and a forgotten password share it with
 * the lock screen (`ClosedFrame`). Nothing animates in; nothing of the vault
 * is drawn.
 */
export function WelcomeColumn({ children, step, aside }: { children: ReactNode; step?: [number, number]; aside?: ReactNode }) {
  return (
    <ClosedFrame progress={step ? <StepBar step={step} /> : undefined} aside={aside}>
      {children}
    </ClosedFrame>
  )
}

interface ScreenProps {
  title: string
  sentence: ReactNode
  /** The Learn more dialog (D94): its title and short paragraphs. */
  learnMore?: { title: string; paragraphs: string[] }
  children?: ReactNode
}

/**
 * One screen's heading (brief F2): the title in the title role (the screen's
 * one `h1`, which takes the focus when the step changes, so a screen reader
 * hears each step), then one sentence, then `Learn more`, a text button that
 * opens a question dialog of short paragraphs with `Got it` (D94).
 */
export function WelcomeScreen({ title, sentence, learnMore, children }: ScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    heading.current?.focus()
  }, [title])
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 ref={heading} tabIndex={-1} className="type-lead text-text-body outline-none">
          {title}
        </h1>
        <p className="type-body text-text-secondary">{sentence}</p>
        {learnMore && (
          // A text button hangs its word on the column's edge, as the title does.
          <div className="-ms-3">
            <Button variant="ghost" onClick={() => setOpen(true)}>
              Learn more
            </Button>
          </div>
        )}
      </div>
      {children}
      {learnMore && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent size="question">
            <DialogHeader>
              <DialogTitle>{learnMore.title}</DialogTitle>
            </DialogHeader>
            <DialogBody>
              {learnMore.paragraphs.map((p) => (
                <p key={p} className="type-body text-text-body">
                  {p}
                </p>
              ))}
            </DialogBody>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Got it</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

/** A group of controls inside a screen: label, field, help, tight together. */
export function WelcomeGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3">{children}</div>
}

/**
 * The screen's buttons (the First run board): in one row at the card's end,
 * the primary last. On a phone they are full width at the foot of the
 * column, the primary first.
 */
export function WelcomeActions({ children }: { children: ReactNode }) {
  const { phone } = useAppFrame()
  return <div className={phone ? "mt-auto flex flex-col gap-3 [&>[data-slot=button]]:w-full" : "flex flex-row-reverse flex-wrap items-start justify-start gap-2 [&>*]:w-auto"}>{children}</div>
}

/** On a phone a screen's form fills the column, so its buttons sit at the foot (first run, joining, the migration, forgot). */
export function useFormFill(): string {
  const { phone } = useAppFrame()
  return `flex flex-col gap-8 ${phone ? "grow" : ""}`
}
