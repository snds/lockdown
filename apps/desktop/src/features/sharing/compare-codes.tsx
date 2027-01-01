import { useState, type FormEvent } from "react"

import { AdaptiveDialog, Button, DigitGroups, TextField } from "@unicron/ui"

import { describeError } from "@/core/client"
import { CameraView } from "@/features/scan/camera-view"
import { useScanClient, type Frame } from "@/features/scan/scan-client"

interface CompareCodesProps {
  /** Whose code, with the twelve groups both screens show; `null` while closed. */
  who: { login: string; code?: string } | null
  description: string
  /** They can't go on without it: an emergency contact. Everywhere else comparing is optional, and the title says so. */
  required?: boolean
  onClose: () => void
  /** They match: the code shown, typed or scanned. A refusal it throws is said here. */
  onMatch: (code: string) => Promise<void>
  /** They don't match: nothing changes, and the screen says what to do. */
  onDiffer: () => void
}

/**
 * Compare codes (the approved Sharing review board, D1068): twelve groups of
 * five digits that read the same on both people's screens. Optional, and
 * titled so, except for an emergency contact. Scanning theirs, or typing the code they read out or send,
 * checks it here instead, for someone who hasn't looked you up yet.
 */
export function CompareCodes({ who, description, required, onClose, onMatch, onDiffer }: CompareCodesProps) {
  const scanner = useScanClient()
  const [error, setError] = useState<string | null>(null)
  const [other, setOther] = useState<"scan" | "type" | null>(null)
  const [busy, setBusy] = useState(false)
  // A code this device can't work out yet leaves typing theirs.
  const typing = other === "type" || (other === null && !who?.code)
  const close = () => {
    setError(null)
    setOther(null)
    onClose()
  }
  const check = async (code: string) => {
    setError(null)
    setBusy(true)
    try {
      await onMatch(code)
      setOther(null)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    await check(String(new FormData(e.currentTarget).get("code") ?? ""))
  }
  const onFrame = async (f: Frame) => {
    const qr = await scanner.contactFrame(f)
    if (!qr) return false
    setOther(null)
    await check(qr)
    return true
  }
  const show = (to: typeof other) => () => {
    setError(null)
    setOther(to)
  }
  return (
    <AdaptiveDialog
      open={who !== null}
      onOpenChange={(o) => !o && close()}
      size="form"
      title={
        <>
          Compare codes with {who?.login}
          {!required && (
            <>
              {" "}
              <span className="font-normal text-text-secondary">Optional</span>
            </>
          )}
        </>
      }
      description={description}
      footer={
        <>
          <Button
            type="button"
            variant="ghost-destructive"
            className="me-auto"
            onClick={() => {
              onDiffer()
              close()
            }}
          >
            They don't match
          </Button>
          <Button type="button" variant="ghost" onClick={close}>
            Not now
          </Button>
          {typing ? (
            <Button type="submit" form="compare-codes" loading={busy}>
              They match
            </Button>
          ) : (
            <Button type="button" loading={busy} disabled={other === "scan"} onClick={() => void check(who?.code ?? "")}>
              They match
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col items-start gap-3">
        {typing && (
          <form id="compare-codes" aria-label="Type their code" className="w-full" onSubmit={(e) => void submit(e)}>
            <TextField label="Their code" name="code" autoComplete="off" helper="What they read out, or the code they sent." error={error ?? undefined} />
          </form>
        )}
        {other === "scan" && <CameraView label="The camera's picture of their QR code" onFrame={onFrame} onError={setError} />}
        {!typing && other === null && (
          <div className="w-full rounded-lg bg-surface-raised px-4 py-3 rule-box *:grid *:w-full *:grid-cols-4 *:gap-y-2 *:text-base">
            <DigitGroups value={who?.code ?? ""} size="sm" label="Numbers to compare" />
          </div>
        )}
        {error && !typing && (
          <p role="alert" className="type-caption text-critical-text">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          {other !== null && who?.code && (
            <Button type="button" variant="ghost" size="sm" onClick={show(null)}>
              Show the numbers
            </Button>
          )}
          {other !== "scan" && (
            <Button type="button" variant="ghost" size="sm" onClick={show("scan")}>
              Scan theirs
            </Button>
          )}
          {!typing && (
            <Button type="button" variant="ghost" size="sm" onClick={show("type")}>
              Type theirs
            </Button>
          )}
        </div>
      </div>
    </AdaptiveDialog>
  )
}
