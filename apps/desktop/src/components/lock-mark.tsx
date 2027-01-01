import { Icon } from "@unicron/ui"

/** Lockdown's mark: the lock on the accent, filling whatever square holds it. */
export function LockMark() {
  return (
    <span className="flex size-full items-center justify-center bg-primary-fill text-primary-on-fill">
      <Icon name="locked" className="size-3/5" />
    </span>
  )
}
