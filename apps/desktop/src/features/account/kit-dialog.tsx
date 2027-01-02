import { useEffect, useState, type FormEvent } from "react"

import { AdaptiveDialog, Banner, Button, TextField } from "@unicron/ui"
import { SecretField } from "@unicron/ui/security/secret-field"

import { Card, CardRow } from "@/components/card-rows"
import { describeError, useClient } from "@/core/client"
import type { OncePage } from "@/core/types"
import { useDepthClient } from "@/features/depth/depth-client"
import { useCaptureProtect } from "@/features/hygiene/hygiene-client"
import { CameraView } from "@/features/scan/camera-view"
import { useScanClient, type Frame } from "@/features/scan/scan-client"

interface KitDialogProps {
  kind: "kit-create" | "kit-verify" | null
  hasAccount: boolean
  /** A new kit in place of the one that exists. */
  replace?: boolean
  onClose: () => void
  /** A new kit's page; nothing after a check that passed. */
  onDone: (page: OncePage | null) => void
}

/** The toast after a check that passed. */
export const KIT_WORKS = "Your kit opens this vault"

type Field = "secretKey" | "recoveryCode" | "password"

/** Which of the check's fields a refusal is about: the first one its sentence names; none, and it belongs to the whole form. */
export function drillFieldOf(message: string): Field | null {
  const words = message.toLowerCase()
  const at = (["secretKey", "recoveryCode", "password"] as const)
    .map((field) => ({ field, i: words.indexOf(field === "secretKey" ? "secret key" : field === "recoveryCode" ? "recovery code" : "password") }))
    .filter((f) => f.i >= 0)
    .sort((a, b) => a.i - b.i)
  return at[0]?.field ?? null
}

/**
 * The recovery kit's two dialogs (the approved Recovery board, D1071):
 *
 * - **Check your recovery kit** (`kit-verify`): scan the code on the page,
 *   or type its two lines. Scanning checks at once. A pass is recorded with
 *   its date. A refusal is the core's sentence under the line it names.
 *   Where this device keeps no Secret Key to compare with, an account's
 *   master password is asked too, since that is what checks it.
 * - **Make a new kit?** (`kit-create`): the old one stops working. With an
 *   account it takes the master password, which the new Secret Key needs.
 *
 * A dialog on a desktop, a sheet on a phone. The typed values leave with it.
 */
export function KitDialog({ kind, hasAccount, replace = false, onClose, onDone }: KitDialogProps) {
  const client = useClient()
  const depth = useDepthClient()
  const scanner = useScanClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ field: Field | null; text: string } | null>(null)
  const [scanning, setScanning] = useState(false)
  const [keyKept, setKeyKept] = useState(true)
  const [secretKey, setSecretKey] = useState("")
  const [recoveryCode, setRecoveryCode] = useState("")
  const [password, setPassword] = useState("")
  const verify = kind === "kit-verify"
  useCaptureProtect(verify)
  const asksPassword = hasAccount && (!verify || !keyKept)

  useEffect(() => {
    if (!verify || !hasAccount || !depth) return
    let live = true
    depth
      .secretKeyStatus()
      .then((s) => live && setKeyKept(s.state !== "not-kept"))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [verify, hasAccount, depth])

  const clear = () => {
    setSecretKey("")
    setRecoveryCode("")
    setPassword("")
    setError(null)
    setScanning(false)
  }
  const close = () => {
    clear()
    onClose()
  }
  const run = async (f: () => Promise<OncePage | null>) => {
    setBusy(true)
    setError(null)
    try {
      const page = await f()
      clear()
      onDone(page)
    } catch (err) {
      const text = describeError(err)
      const field = drillFieldOf(text)
      // A field only shows what it is drawn with.
      const drawn = field === "password" ? asksPassword : verify
      setError({ field: drawn ? field : null, text })
    } finally {
      setBusy(false)
    }
  }
  const check = (key: string, code: string) =>
    run(async () => {
      await client.kitVerify({ secretKey: key.trim(), recoveryCode: code.trim(), password: password || undefined, drill: true })
      return null
    })
  /** The first empty field, said under it. */
  const missing = (): { field: Field; text: string } | null => {
    if (verify && !secretKey.trim()) return { field: "secretKey", text: "Type the Secret Key from your kit, or scan the code." }
    if (verify && !recoveryCode.trim()) return { field: "recoveryCode", text: "Type the recovery code from your kit." }
    if (!verify && asksPassword && !password) return { field: "password", text: "Type your master password." }
    return null
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    const empty = missing()
    if (empty) return setError(empty)
    if (verify) await check(secretKey, recoveryCode)
    else await run(() => client.kitCreate({ replace, password: password || undefined }))
  }
  const onFrame = async (f: Frame) => {
    const kit = await scanner.kitFrame(f)
    if (!kit) return false
    // The lines stay in the fields, so a kit that doesn't open can be seen and fixed.
    setSecretKey(kit.secret_key)
    setRecoveryCode(kit.recovery_code)
    setScanning(false)
    // With a master password still to type, the person checks it themselves.
    if (!asksPassword || password) await check(kit.secret_key, kit.recovery_code)
    return true
  }
  const under = (field: Field) => (error?.field === field ? error.text : undefined)
  const typed = Boolean(secretKey || recoveryCode)

  return (
    <AdaptiveDialog
      open={kind !== null}
      onOpenChange={(o) => !o && close()}
      size="form"
      closeOnOutsideClick={false}
      title={verify ? "Check your recovery kit" : replace ? "Make a new kit?" : "Make your recovery kit"}
      description={verify ? undefined : replace ? "Your old kit stops working. Shred it." : "One page that gets you back in if you lose every device."}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="kit-form" variant={verify && !typed ? "secondary" : "default"} loading={busy}>
            {verify ? "Check" : replace ? "Make new kit" : "Make kit"}
          </Button>
        </>
      }
    >
      <form id="kit-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" aria-label={verify ? "Check your recovery kit" : "New recovery kit"}>
        {verify && (
          <>
            <Card>
              <CardRow
                icon="qr-code"
                title="Scan the code on the page"
                end={
                  <Button type="button" size="sm" variant={typed || scanning ? "secondary" : "default"} onClick={() => setScanning((s) => !s)}>
                    {scanning ? "Stop" : "Scan"}
                  </Button>
                }
              />
            </Card>
            {scanning && (
              <div className="flex justify-center">
                <CameraView
                  label="The camera's picture of your kit"
                  onFrame={onFrame}
                  onError={(text) => {
                    setScanning(false)
                    setError({ field: null, text })
                  }}
                />
              </div>
            )}
            {/* In sight, so a slip can be found against the page; the window stays out of screen captures meanwhile. */}
            <div className="flex flex-col gap-5 [&_input]:font-mono">
              <TextField label="Or type the Secret Key" name="secret-key" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} autoComplete="off" spellCheck={false} error={under("secretKey")} />
              <TextField label="Recovery code" name="recovery-code" value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value)} autoComplete="off" spellCheck={false} error={under("recoveryCode")} />
            </div>
          </>
        )}
        {asksPassword && (
          <SecretField
            mode="edit"
            id="kit-password"
            label="Master password"
            name="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            description={verify ? "Checks the Secret Key with your account, and keeps it on this device." : undefined}
            error={under("password")}
          />
        )}
        {error && error.field === null && <Banner tone="critical" size="compact" title={error.text} />}
      </form>
    </AdaptiveDialog>
  )
}
