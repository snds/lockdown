import { useLayoutEffect, useRef, type ReactNode } from "react"

import { AppFramePageHead, Button, Icon, useAppFrame } from "@unicron/ui"

import { usePageHead } from "@/app/page-head"

/**
 * One Sharing tab in the page's one column (the approved Sharing board,
 * D1061): its list, or what was opened from it. An open one takes the page.
 * The way back is the phone's top bar, or the status line's leading slot at
 * medium width, as for every pushed detail (`setDetailOpen`, `setBack`);
 * beside the whole sidebar there is no line, so the page draws it.
 */
export function SharingPanes({ name, list, detail, onBack, backLabel }: {
  /** The tab's name: the list's region name. */
  name: string
  list: ReactNode
  /** What is open, or null. */
  detail: ReactNode | null
  onBack: () => void
  /** Where Back goes, in words ("People"). */
  backLabel: string
}) {
  const frame = useAppFrame()
  const open = detail !== null
  usePushedDetail(!frame.split && open, onBack, backLabel)
  return open ? (
    <section aria-label={`${name}: open`} className="flex min-w-0 flex-col gap-6">
      {frame.split && (
        <div className="-ms-2">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            <Icon name="chevron--left" data-icon="inline-start" />
            {backLabel}
          </Button>
        </div>
      )}
      {detail}
    </section>
  ) : (
    <section aria-label={name} className="flex min-w-0 flex-col gap-6">
      {list}
    </section>
  )
}

/** Sharing's name and one line, with the page's controls at the end (the approved board). */
export function SharingHead({ children, phoneActions }: { children?: ReactNode; phoneActions?: ReactNode }) {
  const { phone } = useAppFrame()
  // What the shell adds to a page: Check again.
  const { actions } = usePageHead({ title: "Sharing" })
  // A phone's title shares its row with the way into Settings, so the page's controls are icons there (D1065).
  if (phone)
    return (
      <header className="flex flex-col gap-1">
        <AppFramePageHead
          title="Sharing"
          actions={
            <>
              {actions}
              {phoneActions}
            </>
          }
        />
        <p className="type-ui text-text-secondary">Who can open what you share, and what's shared with you.</p>
      </header>
    )
  return (
    <header className="flex items-start justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="type-title">Sharing</h1>
        <p className="type-ui text-text-secondary">Who can open what you share, and what's shared with you.</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        {children}
      </div>
    </header>
  )
}

/** The card a tab's rows sit in: each edge to edge, a hairline between. */
export function ShareList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="list" aria-label={label} className="flex flex-col overflow-hidden rounded-xl rule-box *:rounded-none *:px-4 *:not-first:rule-t">
      {children}
    </div>
  )
}

/** Says to the frame that a detail is pushed, and how to go back, for as long as it is. */
function usePushedDetail(pushed: boolean, onBack: () => void, label: string) {
  const frame = useAppFrame()
  const { setDetailOpen, setBack } = frame
  const latest = useRef(onBack)
  useLayoutEffect(() => {
    latest.current = onBack
  })
  useLayoutEffect(() => {
    if (!pushed) return
    setDetailOpen(true)
    setBack({ label, onBack: () => latest.current() })
    return () => {
      setDetailOpen(false)
      setBack(null)
    }
  }, [pushed, label, setDetailOpen, setBack])
}

/** The head of an open detail: its title, a level under the page's own, with a line over and under it where there is one. */
export function paneHeading(overline: ReactNode, title: ReactNode, caption?: ReactNode) {
  return (
    <header className="flex flex-col gap-1">
      {overline && <p className="type-overline text-text-label">{overline}</p>}
      <h2 className="type-title text-text-body break-words">{title}</h2>
      {caption && <p className="type-body text-text-secondary">{caption}</p>}
    </header>
  )
}
