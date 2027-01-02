import { useCallback, useEffect, useState, type FormEvent } from "react"

import {
  AdaptiveDialog,
  Button,
  FieldRow,
  FieldRowAction,
  RadioGroup,
  RadioRow,
  TextField,
  ToggleRow,
} from "@unicron/ui"

import { describeError, useClient } from "@/core/client"
import type { ApprovalRoute, LockState, RevealGesture } from "@/core/types"
import { useFirstRunClient, type QuickUnlock } from "@/features/unlock/first-run-client"

import { CLIPBOARD_CHOICES, ChangeSetting, SaveError, SettingsCard, idleChoices, idleKey, idleSecs, useRowSize, useSettingSave } from "./setting-rows"

/** The reveal choices with today's sentences (D97). */
const REVEAL: ReadonlyArray<[RevealGesture, string, string]> = [
  ["hold", "Hold to reveal", "Hold shows a value only while you press; release hides it."],
  ["toggle", "Tap to reveal", "Tap shows it until you tap again or 30 seconds pass, for anyone who cannot hold a pointer still."],
]

/** The approvals route as a row's value, and today's sentence for it. */
export function approvalWords(route: ApprovalRoute | null): { value: string; line: string } {
  if (route === null) return { value: "Checking…", line: "Checking what this computer offers." }
  if (route.route === "platform") return { value: route.method, line: `Using or approving protected things is confirmed with ${route.method}. Revealing one asks for your master password.` }
  if (route.route === "password") return { value: "Master password", line: "This computer has no built-in check, so protected things ask for your master password." }
  return {
    value: "This window",
    line: "No account yet and no built-in check on this computer: protected things ask you to confirm in this window. Register an account to protect them with a password.",
  }
}

interface LockSettingsProps {
  surface: "desktop" | "web"
  /** The lock timers changed: the shell reads the core's lock state again. */
  onLock: (state: LockState) => void
}

/**
 * Settings → Lock and unlock (brief T1, D1062), on the desktop and in the
 * web vault: Auto-lock, the out-of-view lock, quick unlock and the approvals
 * route (desktop), Clipboard and Reveal. Every control saves at once (T0).
 */
export function LockSettings({ surface, onLock }: LockSettingsProps) {
  const client = useClient()
  const frc = useFirstRunClient()
  const size = useRowSize()
  const relock = useCallback(async () => onLock(await client.lockState()), [client, onLock])
  const { settings, save, busy, errorOf } = useSettingSave(relock)
  const [approvals, setApprovals] = useState<ApprovalRoute | null>(null)
  const [quick, setQuick] = useState<QuickUnlock | null>(null)
  const desktop = surface === "desktop"
  const web = !desktop

  useEffect(() => {
    if (!desktop) return
    client.approvalRoute("use").then(setApprovals, () => setApprovals(null))
  }, [client, desktop])
  useEffect(() => {
    if (!frc) return
    frc.quickUnlock().then(setQuick, () => setQuick(null))
  }, [frc])

  // On the web, a tab with no idle time yet shows the default it runs on (10 minutes).
  const idle = web ? (settings.idle_lock_secs ?? 600) : settings.idle_lock_secs
  const approval = approvalWords(approvals)
  const quickName = quick?.kind === "touch_id" ? "Touch ID" : quick?.kind === "windows_hello" ? "Windows Hello" : null

  return (
    <div className="flex flex-col gap-3">
      <SettingsCard>
      <ChangeSetting
        label="Auto-lock"
        choices={idleChoices(surface)}
        current={idleKey(idle)}
        onPick={(key) => void save("idle", { idle_lock_secs: idleSecs(key) })}
        busy={busy === "idle"}
        error={errorOf("idle")}
      />
      <div>
        <ToggleRow
          label={web ? "Lock when this tab is out of view" : "Lock when the window is out of view"}
          description="After 5 minutes."
          checked={settings.hidden_lock_secs !== null}
          onCheckedChange={(on) => void save("hidden", { hidden_lock_secs: on ? 300 : null })}
          disabled={busy === "hidden"}
        />
        <SaveError text={errorOf("hidden")} />
      </div>
      {quickName && (
        // No switch: the core has no setting that turns quick unlock on, so the row says where it stands (app spec, "no data").
        <FieldRow
          size={size}
          label={quickName}
          description={quick?.available ? "Opens the vault. Lockdown still asks for your master password at each start and every 14 days." : (quick?.why ?? undefined)}
        >
          {quick?.available ? "Available" : "Not yet"}
        </FieldRow>
      )}
      {desktop && (
        <FieldRow size={size} label="Approvals" description={approval.line}>
          {approval.value}
        </FieldRow>
      )}
      <ChangeSetting
        label="Clipboard"
        choices={CLIPBOARD_CHOICES}
        current={String(settings.clipboard_clear_secs)}
        onPick={(key) => void save("clipboard", { clipboard_clear_secs: Number(key) })}
        description={
          web
            ? "In a browser the copied value passes through this page. It is cleared if the clipboard still holds it, unless you copied something from Lockdown since."
            : "Cleared only if the clipboard still holds what Lockdown copied."
        }
        busy={busy === "clipboard"}
        error={errorOf("clipboard")}
      />
      <div>
        <FieldRow size="stacked" label="Reveal">
          <RadioGroup aria-label="Reveal" value={settings.reveal} onValueChange={(v) => v !== settings.reveal && void save("reveal", { reveal: v as RevealGesture })} disabled={busy === "reveal"}>
            {REVEAL.map(([value, label, line], i) => (
              <RadioRow key={value} value={value} label={label} description={line} rule={i === 0 ? "none" : "top"} />
            ))}
          </RadioGroup>
        </FieldRow>
        <SaveError text={errorOf("reveal")} />
      </div>
      </SettingsCard>
      <p className="type-caption text-text-secondary">
        {web ? "Unlocking asks for the master password. Closing the tab ends everything at once." : "The vault also locks when this computer wakes from sleep."}
      </p>
    </div>
  )
}

/** Your name, where this build has one to keep: the web vault doesn't. */
export function NameSetting() {
  const client = useClient()
  const frc = useFirstRunClient()
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    if (!frc) return
    client.probe().then((p) => setName(p.name ?? null), () => setName(null))
  }, [frc, client])
  return frc && name !== null ? <NameRow name={name} onSaved={setName} save={(value) => frc.setName(value)} /> : null
}

/** The name on the lock screen (brief T1), changed in a name prompt with its own Save. */
function NameRow({ name, onSaved, save }: { name: string; onSaved: (name: string) => void; save: (name: string) => Promise<string> }) {
  const size = useRowSize()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const value = String(new FormData(e.currentTarget).get("name") ?? "").trim()
    setSaving(true)
    setError(null)
    save(value).then(
      (saved) => {
        onSaved(saved)
        setOpen(false)
      },
      (err) => setError(describeError(err)),
    ).finally(() => setSaving(false))
  }

  return (
    <>
      <FieldRow
        size={size}
        label="Your name"
        description="Shown when Lockdown is locked. It stays on this computer."
        action={
          <FieldRowAction
            onClick={() => {
              setError(null)
              setOpen(true)
            }}
          >
            Change
          </FieldRowAction>
        }
      >
        {name || "Not set"}
      </FieldRow>
      <AdaptiveDialog
        open={open}
        onOpenChange={setOpen}
        size="question"
        overline="Your name"
        title="Change your name"
        description="Shown when Lockdown is locked. It stays on this computer."
      >
        <form onSubmit={submit} className="flex flex-col gap-6">
          <TextField label="Name" name="name" defaultValue={name} autoComplete="name" error={error ?? undefined} autoFocus />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save name
            </Button>
          </div>
        </form>
      </AdaptiveDialog>
    </>
  )
}

/** Settings → Browsers' passkey switch (brief T1); the system-wide provider is deferred (D122). */
export function PasskeySetting() {
  const { settings, save, busy, errorOf } = useSettingSave()
  return (
    <SettingsCard>
      <div>
        <ToggleRow
          label="Offer Lockdown's passkeys in browsers"
          description="A connected browser offers the passkeys in Lockdown and can save new ones here."
          checked={settings.browser_passkeys ?? true}
          onCheckedChange={(on) => void save("passkeys", { browser_passkeys: on })}
          disabled={busy === "passkeys"}
        />
        <SaveError text={errorOf("passkeys")} />
      </div>
    </SettingsCard>
  )
}
