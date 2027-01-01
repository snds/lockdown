import { cn } from "@unicron/ui"

/** From here to the end the pill turns amber: a code typed now may not arrive in time. */
export const EXPIRING_S = 5

/**
 * The time a one-time code has left (Sean's rule for codes, D1056): a pill
 * with a ring that empties and the seconds in two digits. Amber in the last
 * five. A Unicron gap: its CodeDisplay draws a bar and `18s`.
 */
export function TimePill({ left, period }: { left: number; period: number }) {
  const secs = Math.max(0, Math.ceil(left))
  const share = Math.min(1, secs / Math.max(1, period))
  const late = secs <= EXPIRING_S
  return (
    <span role="timer" aria-label={`${secs} ${secs === 1 ? "second" : "seconds"} left`} data-expiring={late ? "" : undefined} className="inline-flex h-6 shrink-0 items-center gap-1.5 self-center rounded-full bg-surface-selected ps-1.5 pe-2 text-text-secondary">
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
          className={cn("transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none", late ? "stroke-needs-you-fill" : "stroke-current")}
        />
      </svg>
      <span aria-hidden="true" className="font-mono text-xs leading-4 font-medium tabular-nums">
        {String(secs).padStart(2, "0")}
      </span>
    </span>
  )
}
