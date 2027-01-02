import { useCallback, useMemo, useState } from "react"

import { useNeedsYouSource, type NeedsYouEntry } from "@/app/needs-you"
import { describeError } from "@/core/client"

import { CompareCodes } from "./compare-codes"
import { RESET_TITLE, acceptedNotice, changeHint } from "./key-resets-words"
import { useSharingClient, type KeyChangeView } from "./sharing-client"

interface KeyChangesProps {
  changes: KeyChangeView[]
  online: boolean
  onChanged: () => void
  onNotice: (text: string) => void
  /** A yes that failed, in the core's words; the screen shows it as a critical Banner. */
  onError: (words: string) => void
}

/**
 * People whose keys changed, for you to accept (D1068): needs-you row 6, on
 * Sharing only, like the owner's question (`KeyResets`). Accept changes is
 * one press with no gate, because it hands nobody a key. Comparing codes
 * first is a link, never in the way. Not now hides it until Sharing is
 * opened again.
 */
export function KeyChanges({ changes, online, onChanged, onNotice, onError }: KeyChangesProps) {
  const sharing = useSharingClient()
  const [later, setLater] = useState<string[]>([])
  const [comparing, setComparing] = useState<KeyChangeView | null>(null)
  const shown = online ? changes.filter((c) => !later.includes(c.account_id)) : []
  const accept = useCallback(
    async (change: KeyChangeView, code?: string) => {
      const login = await sharing.acceptKeys(change.account_id, code)
      onNotice(acceptedNotice(login))
      onChanged()
    },
    [sharing, onNotice, onChanged],
  )
  return (
    <>
      {shown.map((c) => (
        <KeyChange key={c.account_id} change={c} onAccept={accept} onCompare={setComparing} onError={onError} onLater={() => setLater((l) => [...l, c.account_id])} />
      ))}
      <CompareCodes
        who={comparing}
        description="For extra certainty, check these numbers match the ones on their device, in person or on a call. You can also just accept their changes."
        onClose={() => setComparing(null)}
        onMatch={async (code) => {
          await accept(comparing!, code)
          setComparing(null)
        }}
        onDiffer={() => onNotice(`Nothing accepted. Ask ${comparing!.login} if they got a new device`)}
      />
    </>
  )
}

function KeyChange({ change, onAccept, onCompare, onError, onLater }: { change: KeyChangeView; onAccept: (c: KeyChangeView) => Promise<void>; onCompare: (c: KeyChangeView) => void; onError: (words: string) => void; onLater: () => void }) {
  const [busy, setBusy] = useState(false)
  const entry = useMemo<NeedsYouEntry>(() => {
    const yes = async () => {
      setBusy(true)
      try {
        await onAccept(change)
      } catch (e) {
        onError(describeError(e))
      } finally {
        setBusy(false)
      }
    }
    return {
      id: `keys:${change.account_id}`,
      priority: 6,
      title: RESET_TITLE,
      line: change.words,
      hint: changeHint(change.waiting),
      linkAction: { label: "Compare codes first", onClick: () => onCompare(change) },
      action: { label: "Accept changes", onClick: () => void yes(), busy },
      textAction: { label: "Not now", onClick: onLater },
      shows: "sharing",
    }
  }, [change, busy, onAccept, onCompare, onError, onLater])
  useNeedsYouSource(entry)
  return null
}
