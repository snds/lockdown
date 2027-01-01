import { useId, type ReactNode } from "react"

import { Icon, cn } from "@unicron/ui"

/** The card an open item's rows sit in (the approved Vault board, D1056): each row edge to edge, a hairline between. `labels` false keeps the rows' labels for a screen reader only, where the card's heading already says what they are. */
export function ItemCard({ labels = true, children }: { labels?: boolean; children: ReactNode[] }) {
  return (
    <div role="list" className={cn("flex flex-col rounded-xl bg-surface-raised rule-box in-data-[slot=crown-jewel-surface]:bg-transparent [--c-field-row-label-width:--spacing(28)]", !labels && "[&_[data-slot=field-row-label]]:sr-only")}>
      {children.filter(Boolean).map((row, i) => (
        <div role="listitem" key={i} className="px-3.5 not-first:rule-t">
          {row}
        </div>
      ))}
    </div>
  )
}

interface FoldProps {
  title: string
  /** One line of what is inside, while it is shut. */
  summary?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

/**
 * One fold of the card under an item: shut, it is a row with its name and
 * what is inside in one line; open, its rows follow.
 */
export function ItemFold({ title, summary, open, onOpenChange, children }: FoldProps) {
  const id = useId()
  return (
    <section aria-label={title} className="not-first:rule-t">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-describedby={!open && summary ? `${id}-summary` : undefined}
          onClick={() => onOpenChange(!open)}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left type-ui text-text-body hover:bg-state-hover active:bg-state-pressed"
        >
          <span aria-hidden="true" className={cn("inline-flex shrink-0 text-text-label transition-transform duration-(--motion-fast) motion-reduce:transition-none", open && "rotate-90")}>
            <Icon name="chevron--right" size="sm" />
          </span>
          <span className="shrink-0 font-medium">{title}</span>
          {!open && summary && (
            <span id={`${id}-summary`} className="min-w-0 truncate text-text-label">
              {summary}
            </span>
          )}
        </button>
      </h3>
      {open && (
        <div id={id} className="flex flex-col px-3.5 pb-2 [--c-field-row-label-width:--spacing(35)]">
          {children}
        </div>
      )}
    </section>
  )
}
