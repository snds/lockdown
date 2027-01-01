import { useEffect, useState } from "react"

import { AdaptiveMenu, AdaptiveMenuItem, Badge, Button, Icon, IconButton, cn } from "@unicron/ui"
import { groupCode, spellCode } from "@unicron/ui/security/code-display"
import { useCopyCountdown } from "@unicron/ui/security/copy-countdown"

import { useGate } from "@/app/gate"
import { notify } from "@/app/notify"
import { FadeText } from "@/components/fade-text"
import { EXPIRING_S, TimePill } from "@/components/time-pill"
import { describeError } from "@/core/client"
import type { CodeView } from "@/core/types"
import { useQuickClient } from "@/features/quick/quick-client"
import { useCodeActions } from "@/features/vault/code-display"
import { CodeLargeType } from "@/features/vault/large-type"

interface CodeCardProps {
  view: CodeView
  /** The host clock and this code's end, from `useCodes`. */
  now: number
  expiresAt: number | null
  /** The item asks before every use: its code stays dots until the person shows it. */
  guarded: boolean
  /** A card in the grid; on a phone, a row between hairlines. */
  layout: "card" | "row"
  onOpenItem?: (itemId: string) => void
}

/** What a card is called, and the line under it: the item, then the account when the title doesn't already say it. */
export function codeWords(view: CodeView): { title: string; under: string } {
  const title = view.title || view.issuer || view.account || "Code"
  const has = (part: string | null) => Boolean(part) && title.toLowerCase().includes(part!.toLowerCase())
  const under = [view.issuer, view.account].filter((p): p is string => Boolean(p) && !has(p)).join(" · ")
  return { title, under }
}

/**
 * One code on the Codes page (the approved Codes board, D1060): what it is
 * for, the code, its time pill and Copy. In the last five seconds Copy takes
 * the next code and says so, as on an item (D1056). A counter code has "Next
 * code" and no pill. A protected item's code is dots with Show: the core asks
 * before it hands the code over, and the dots come back when the code turns
 * over. The ⋯ holds what the card doesn't: the item and large type.
 */
export function CodeCard({ view, now, expiresAt, guarded, layout, onOpenItem }: CodeCardProps) {
  const quick = useQuickClient()
  const gate = useGate()
  const { copy, clear, advance, advanced, clearSecs } = useCodeActions(view)
  const [big, setBig] = useState(false)
  const [busy, setBusy] = useState(false)
  const [shownCode, setShownCode] = useState<string | null>(null)
  const [cleared, setCleared] = useState(false)
  // The shell says whether it cleared; if the person copied something else since, nothing here says "Cleared".
  const clipboard = useCopyCountdown(clearSecs, () => void clear().then(setCleared))

  const timed = expiresAt !== null && view.variant !== "hotp"
  const left = timed ? Math.max(0, expiresAt - now) : 0
  const code = advanced?.code ?? view.current
  // A counter moved on here was approved for that step, so its new code shows.
  const hidden = guarded && shownCode !== code && advanced === null
  const copiesNext = timed && left <= EXPIRING_S && Boolean(view.next)
  const { title, under } = codeWords(view)
  const off = busy || gate.asking

  // A shown code that turned over is not kept.
  useEffect(() => {
    if (shownCode !== null && shownCode !== code) setShownCode(null)
  }, [shownCode, code])

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await what()
    } catch {
      // The action has said why in a toast; the card stays as it was.
    } finally {
      setBusy(false)
    }
  }
  const onCopy = () =>
    run(async () => {
      await copy(code, copiesNext ? "next" : "code")
      setCleared(false)
      clipboard.start()
    })
  const reveal = () =>
    run(async () => {
      try {
        setShownCode(new TextDecoder().decode(await gate.run((g) => quick.quickCode(view.item_id, view.field_id, g))))
      } catch (e) {
        notify(describeError(e))
      }
    })

  const caption = [under, timed ? "" : "Counter"].filter(Boolean).join(" · ")
  const said = clipboard.state === "counting" ? `Clears in ${clipboard.secondsLeft} s` : clipboard.state !== "idle" && cleared ? "Cleared" : ""
  return (
    <div data-slot="code-card" data-layout={layout} className={cn("flex min-w-0 flex-1 flex-col gap-2.5", layout === "card" ? "rounded-xl p-4 rule-box" : "px-4 py-3")}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-sm leading-5 font-medium text-text-primary">
            <FadeText>{title}</FadeText>
          </h2>
          <span className="flex min-h-4 min-w-0 items-center gap-1 text-xs leading-4 text-text-tertiary">
            {said ? (
              <span aria-hidden="true">{said}</span>
            ) : (
              <>
                {caption && (
                  <span className="min-w-0">
                    <FadeText>{caption}</FadeText>
                  </span>
                )}
                {guarded && (
                  <span className="inline-flex shrink-0 items-center gap-1">
                    {caption && <span aria-hidden="true">·</span>}
                    <Icon name="locked" size={12} />
                    Protected
                  </span>
                )}
              </>
            )}
          </span>
          {/* The seconds tick on screen only; a screen reader hears the copy and the clear once each. */}
          <span role="status" className="sr-only">
            {clipboard.state === "counting" ? "Copied" : said}
          </span>
        </div>
        <span className="-me-1.5 -mt-1">
          <AdaptiveMenu title={title} align="end" trigger={<IconButton label={`More actions for ${title}`} icon="overflow-menu--horizontal" variant="ghost" size="icon-sm" />}>
            {onOpenItem && (
              <AdaptiveMenuItem icon="launch" onSelect={() => onOpenItem(view.item_id)}>
                Open item
              </AdaptiveMenuItem>
            )}
            <AdaptiveMenuItem icon="text--scale" disabled={off || hidden} onSelect={() => setBig(true)}>
              Show large type
            </AdaptiveMenuItem>
          </AdaptiveMenu>
        </span>
      </div>
      {view.warnings.includes("issuer-equals-login") && <Badge tone="warning">Same account you sign in with</Badge>}
      <div className="mt-auto flex h-8 items-center gap-2.5">
        <span aria-hidden="true" data-slot="code-card-code" className={cn("font-mono leading-8 font-medium tracking-[0.06em] whitespace-nowrap tabular-nums", code.length > 6 ? "text-xl" : "text-2xl", hidden && "text-text-tertiary")}>
          {groupCode(code)
            .map((g) => (hidden ? "•".repeat(g.length) : g))
            .join(" ")}
        </span>
        <span className="sr-only">{hidden ? "Hidden" : spellCode(code)}</span>
        {timed && !hidden && <TimePill left={left} period={view.period} />}
        <span className={cn("ms-auto flex shrink-0 items-center gap-1", !hidden && "-me-2")}>
          {!timed && (
            <Button variant="ghost" size="sm" disabled={off} onClick={() => void run(advance)}>
              Next code
            </Button>
          )}
          {hidden ? (
            <Button variant="secondary" size="sm" disabled={off} onClick={() => void reveal()}>
              Show
            </Button>
          ) : (
            <Button variant="ghost" size="sm" disabled={off || !code} onClick={() => void onCopy()}>
              {copiesNext ? "Copy next" : "Copy"}
            </Button>
          )}
        </span>
      </div>
      {/* Large type draws the code that shows here already, and follows it as it turns over (Lockdown 28). */}
      <CodeLargeType open={big && !hidden} onOpenChange={setBig} current={code} named={title} now={now} expiresAt={expiresAt} groupSize={code.length === 8 ? 4 : 3} />
    </div>
  )
}
