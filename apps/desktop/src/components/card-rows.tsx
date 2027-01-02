import { useId, useState, type ReactNode } from "react"

import { Icon, type IconName } from "@unicron/ui"

/**
 * A card of rows as the approved import, export, recovery and emergency
 * boards draw them (D1070): rows edge to edge with a hairline between.
 */
export function Card({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div role={label ? "group" : undefined} aria-label={label} className="flex flex-col overflow-hidden rounded-xl bg-surface-raised rule-box *:not-first:rule-t">
      {children}
    </div>
  )
}

/** A card under its quiet heading. */
export function CardGroup({ title, level = 2, children }: { title: string; level?: 2 | 3; children: ReactNode }) {
  const id = useId()
  const Heading = level === 2 ? "h2" : "h3"
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <Heading id={id} className="type-ui text-text-secondary">
        {title}
      </Heading>
      <Card>{children}</Card>
    </section>
  )
}

interface CardRowProps {
  title: ReactNode
  /** One quieter line under the title. */
  detail?: ReactNode
  /** What starts the row: a person's picture, or a mark. */
  lead?: ReactNode
  icon?: IconName
  /** Amber: this row needs the person. With no icon, an amber dot starts it. */
  needsYou?: boolean
  /** What ends the row: a value, a control, a button. */
  end?: ReactNode
  /** Names the control at the end. */
  titleId?: string
}

/** One row: what it is, a line about it, and what you can do. */
export function CardRow({ title, detail, lead, icon, needsYou, end, titleId }: CardRowProps) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3">
      {lead}
      {icon && (
        <span aria-hidden="true" className={`flex shrink-0 ${needsYou ? "text-warning" : "text-text-secondary"}`}>
          <Icon name={icon} size={20} />
        </span>
      )}
      {needsYou && !icon && <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 self-start rounded-full bg-needs-you-fill" />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div id={titleId} className="type-ui text-text-body">
          {title}
        </div>
        {detail && <div className="type-caption text-text-secondary">{detail}</div>}
      </div>
      {end !== undefined && <div className="flex shrink-0 items-center gap-1 type-ui">{end}</div>}
    </div>
  )
}

interface CardLinkProps extends Pick<CardRowProps, "title" | "detail" | "lead"> {
  onClick: () => void
  /** What ends the row: a chevron where it goes somewhere, a plus where it adds. */
  end?: IconName
  disabled?: boolean
}

/** A row that is one button and goes somewhere: a chevron ends it. */
export function CardLink({ title, detail, lead, onClick, end = "chevron--right", disabled }: CardLinkProps) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start enabled:hover:bg-state-hover focus-visible:-outline-offset-2">
      {lead}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-ui text-text-body">{title}</span>
        {detail && <span className="type-caption text-text-secondary">{detail}</span>}
      </span>
      <span aria-hidden="true" className="flex shrink-0 text-text-secondary">
        <Icon name={end} size={20} />
      </span>
    </button>
  )
}

/** A row that opens to show more under it. */
export function CardDisclosure({ title, detail, children }: { title: ReactNode; detail?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="flex flex-col">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start hover:bg-state-hover focus-visible:-outline-offset-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="type-ui text-text-body">{title}</span>
          {detail && <span className="type-caption text-text-secondary">{detail}</span>}
        </span>
        <span aria-hidden="true" className="flex shrink-0 text-text-secondary">
          <Icon name={open ? "chevron--up" : "chevron--down"} size={20} />
        </span>
      </button>
      <div id={id} hidden={!open} className="px-4 pb-4">
        {children}
      </div>
    </div>
  )
}
