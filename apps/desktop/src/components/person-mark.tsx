/** A person's mark: the first letter of their name, in a circle. The row beside it says who. */
export function PersonMark({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-selected text-xs font-semibold text-text-body">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}
