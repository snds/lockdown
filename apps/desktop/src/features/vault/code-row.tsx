import { useState } from "react"

import { AdaptiveMenuItem, Badge, FieldRow, FieldRowAction } from "@unicron/ui"
import { groupCode, spellCode } from "@unicron/ui/security/code-display"
import { useCopyCountdown } from "@unicron/ui/security/copy-countdown"
import { useCrownJewel } from "@unicron/ui/security/crown-jewel"

import { useGate } from "@/app/gate"
import { EXPIRING_S, TimePill } from "@/components/time-pill"
import type { CodeView } from "@/core/types"

import { useCodeActions } from "./code-display"
import type { RowSize } from "./item-field"
import { CodeLargeType } from "./large-type"

interface CodeRowProps {
  view: CodeView
  /** The host clock and this code's end, from `useCodes`. */
  now: number
  expiresAt: number | null
  label: string
  itemTitle: string
  size: RowSize
}

/**
 * A one-time code on an item (the approved Vault board, D1056): a row like
 * the others, with the code, its time pill and Copy. In the last five
 * seconds Copy takes the next code, and says so, so nobody pastes one that
 * dies on the way. A counter code has no time: it has "Next code" instead. In
 * a protected item the code stays hidden until asked for, one code at a time.
 * Its ⋯ holds "Show large type".
 */
export function CodeRow({ view, now, expiresAt, label, itemTitle, size }: CodeRowProps) {
  const gate = useGate()
  const jewel = useCrownJewel()
  const { copy, clear, advance, advanced, clearSecs } = useCodeActions(view)
  const [big, setBig] = useState(false)
  const [busy, setBusy] = useState(false)
  const [shownCode, setShownCode] = useState<string | null>(null)
  const clipboard = useCopyCountdown(clearSecs, () => void clear())

  const timed = expiresAt !== null && view.variant !== "hotp"
  const left = timed ? Math.max(0, expiresAt - now) : 0
  const code = advanced?.code ?? view.current
  const hidden = jewel.gated && shownCode !== code
  const copiesNext = timed && left <= EXPIRING_S && Boolean(view.next)
  const named = [view.issuer, view.account].filter(Boolean).join(" · ") || itemTitle

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await what()
    } catch {
      // The action has said why in a toast; the row stays as it was.
    } finally {
      setBusy(false)
    }
  }
  const onCopy = () =>
    run(async () => {
      if (jewel.gated && !(await jewel.requestProof("use"))) return
      const which = copiesNext ? "next" : "code"
      await copy(which === "next" ? view.next! : code, which)
      clipboard.start()
    })

  const off = busy || gate.asking
  return (
    <>
      <FieldRow
        size={size}
        label={label}
        badge={view.warnings.includes("issuer-equals-login") ? <Badge tone="warning">Same account you sign in with</Badge> : undefined}
        meta={
          clipboard.state === "idle" ? undefined : (
            <>
              {/* The seconds tick on screen only; a screen reader hears the copy and the clear once each. */}
              <span aria-hidden="true">{clipboard.state === "counting" ? `Clears in ${clipboard.secondsLeft} s` : "Cleared"}</span>
              <span role="status" className="sr-only">
                {clipboard.state === "counting" ? "Copied" : "Cleared"}
              </span>
            </>
          )
        }
        action={
          <>
            {!timed && (
              <FieldRowAction disabled={off} onClick={() => void run(advance)}>
                Next code
              </FieldRowAction>
            )}
            {hidden && <FieldRowAction onClick={() => setShownCode(code)}>Show</FieldRowAction>}
            <FieldRowAction disabled={off || !code} onClick={() => void onCopy()}>
              {copiesNext ? "Copy next" : "Copy"}
            </FieldRowAction>
          </>
        }
        menu={
          <AdaptiveMenuItem icon="text--scale" disabled={gate.asking} onSelect={() => setBig(true)}>
            Show large type
          </AdaptiveMenuItem>
        }
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className="font-mono text-lg leading-6 font-medium tracking-[0.06em] whitespace-nowrap tabular-nums">
            {groupCode(code)
              .map((g) => (hidden ? "•".repeat(g.length) : g))
              .join(" ")}
          </span>
          <span className="sr-only">{hidden ? "Hidden" : spellCode(code)}</span>
          {timed && <TimePill left={left} period={view.period} />}
        </span>
      </FieldRow>
      {/* Large type follows the live code with its countdown (Lockdown 28). */}
      <CodeLargeType open={big} onOpenChange={setBig} current={view.current} named={named} now={now} expiresAt={expiresAt} />
    </>
  )
}
