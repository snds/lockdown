import { useEffect, useState } from "react"

import { AdaptiveDialog, Banner, Button, IconButton, NativeSelect, NativeSelectOption, RadioGroup, RadioRow, TextField, ToggleRow } from "@unicron/ui"

import { useGate } from "@/app/gate"
import { useSettings } from "@/app/settings"
import { Card, CardRow } from "@/components/card-rows"
import { describeError, useClient } from "@/core/client"
import { encodeSecret } from "@/core/secret-bytes"
import type { ExportDone, ExportPreview, LeftOutView } from "@/core/types"
import { protectFor, useHygieneClient } from "@/features/hygiene/hygiene-client"
import { useVaults } from "@/features/organization/vaults-context"
import { isMac } from "@/features/palette/palette-model"
import { SettingsCard } from "@/features/settings/setting-rows"

import { EXPORT_KINDS, MIN_PASSWORD, PLAIN_FORMATS, carriesLine, folderOf, leftOutLine, type ExportKind } from "./export-model"

interface ExportDialogProps {
  open: boolean
  onClose: () => void
  onNotice: (text: string) => void
}

/** A password for the file, made by the core: five words, easy to write down. */
const WORDS = { style: "words", words: 5, separator: "-" } as const

/**
 * Export (the approved board, D1070): three kinds of file, what goes in
 * it, and for a locked one a password Lockdown made, shown so it can be
 * written down, or the person's own. A file with no password says so in
 * amber and on its button, and that press is the yes the core asks for.
 * The computer's own save dialog opens next, and the core writes the file
 * there after the `Reveal` gate; its bytes never come to this window.
 */
export function ExportDialog({ open, onClose, onNotice }: ExportDialogProps) {
  const client = useClient()
  const gate = useGate()
  const hygiene = useHygieneClient()
  const { settings } = useSettings()
  const { vaults } = useVaults()
  const [kind, setKind] = useState<ExportKind>("backup")
  const [plain, setPlain] = useState<(typeof PLAIN_FORMATS)[number]["id"]>("csv")
  const [vault, setVault] = useState("")
  const [counted, setCounted] = useState<{ key: string; preview: ExportPreview } | null>(null)
  const [round, setRound] = useState(0)
  const [choosing, setChoosing] = useState<LeftOutView[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<ExportDone | null>(null)
  // The password is on screen on purpose: a file whose password wasn't written down is lost. Cleared on close.
  const [password, setPassword] = useState("")
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [made, setMade] = useState<number | null>(null)
  const [another, setAnother] = useState(0)

  const sealed = kind !== "other"
  const format = kind === "backup" ? "lockdown" : kind === "keepass" ? "kdbx" : plain
  // A locked Lockdown backup and a readable one differ in the protected items they carry (doc 48).
  const key = `${format}|${sealed}|${vault}`
  const preview = counted?.key === key ? counted.preview : null

  useEffect(() => {
    if (!open) return
    let live = true
    client
      .exportPreview(format, vault || null, sealed)
      .then((p) => live && setCounted({ key, preview: p }))
      .catch((e) => live && setError(describeError(e)))
    return () => {
      live = false
    }
  }, [client, open, format, sealed, vault, key, round])

  // Lockdown makes the password; without one the field is empty and the person types theirs.
  useEffect(() => {
    if (!open) return
    let live = true
    let mine: number | undefined
    client
      .makeSecret(WORDS)
      .then(async (m) => {
        mine = m.made
        const bytes = await client.madeSecret(m.made)
        const words = new TextDecoder().decode(bytes)
        bytes.fill(0)
        if (!live) return
        // On screen, so kept out of screen captures as a revealed password is.
        protectFor(hygiene)
        setPassword(words)
        setPasswordError(null)
        setMade(m.made)
      })
      .catch(() => {})
    return () => {
      live = false
      setMade(null)
      if (mine !== undefined) client.dropMade(mine).catch(() => {})
    }
  }, [client, hygiene, open, another])

  const close = () => {
    setPassword("")
    setPasswordError(null)
    setKind("backup")
    setChoosing(null)
    setError(null)
    setDone(null)
    setBusy(false)
    onClose()
  }

  const copy = async () => {
    if (made === null) return
    try {
      await client.copyMade(made, settings.clipboard_clear_secs)
      onNotice("Copied")
    } catch (e) {
      setError(describeError(e))
    }
  }

  const save = async () => {
    setError(null)
    setPasswordError(null)
    if (sealed && password.length < MIN_PASSWORD) {
      setPasswordError(`Use at least ${MIN_PASSWORD} characters.`)
      return
    }
    const typed = sealed ? encodeSecret(password) : undefined
    setBusy(true)
    try {
      const target = await client.exportChoose(format, sealed)
      if (!target) return
      const result = await gate.run((g) => client.exportSave({ target: target.token, format, password: typed, plainConfirmed: !sealed, vault: vault || null }, g))
      setPassword("")
      setDone(result)
    } catch (e) {
      setError(describeError(e))
    } finally {
      typed?.fill(0)
      setBusy(false)
    }
  }

  const refused = error && <Banner tone="critical" size="compact" title={error} />

  if (done) {
    const name = done.path.slice(folderOf(done.path).length).replace(/^[\\/]/, "")
    const locked = done.preview.encrypted
    return (
      <AdaptiveDialog open={open} onOpenChange={(o) => !o && close()} size="form" title={<span role="status">{locked ? "Backup saved" : "File saved"}</span>} footer={<Button onClick={close}>Done</Button>}>
        <div className="flex flex-col gap-5">
          <Card>
            <CardRow
              icon={locked ? "document" : "warning"}
              needsYou={!locked}
              title={name}
              detail={locked ? `${folderOf(done.path)} · ${carriesLine(done.preview)}` : "Anyone who gets it can read your passwords. Delete it once the other app has it."}
              end={
                <Button variant="secondary" size="sm" onClick={() => void client.exportShow().catch((e) => setError(describeError(e)))}>
                  {isMac() ? "Show in Finder" : "Show in folder"}
                </Button>
              }
            />
          </Card>
          {refused}
        </div>
      </AdaptiveDialog>
    )
  }

  if (choosing) {
    return (
      <AdaptiveDialog
        open={open}
        onOpenChange={(o) => !o && close()}
        size="form"
        closeOnOutsideClick={false}
        title="Protected items to include"
        footer={
          <Button
            onClick={() => {
              setChoosing(null)
              setRound((n) => n + 1)
            }}
          >
            Done
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <p className="type-body text-text-secondary">These go in every export and backup from now on, as safe as the file they're in.</p>
          <SettingsCard label="Protected items">
            {choosing.map((l) => (
              <IncludeRow key={l.id} item={l} onError={setError} />
            ))}
          </SettingsCard>
          {refused}
        </div>
      </AdaptiveDialog>
    )
  }

  const leftOut = preview && leftOutLine(preview)
  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(o) => !o && !busy && close()}
      size="form"
      closeOnOutsideClick={false}
      title="Export"
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!preview}>
            {sealed ? "Save file" : "Save without a password"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Card>
          <RadioGroup
            aria-label="Kind of file"
            value={kind}
            onValueChange={(v) => {
              setKind(v as ExportKind)
              setError(null)
            }}
          >
            {EXPORT_KINDS.map((k, i) => (
              <RadioRow key={k.id} value={k.id} label={k.label} description={k.detail} rule={i === 0 ? "none" : "top"} disabled={busy} />
            ))}
          </RadioGroup>
        </Card>
        <Card>
          {!sealed && (
            <CardRow
              titleId="export-plain"
              title="Kind of file"
              detail={PLAIN_FORMATS.find((f) => f.id === plain)?.detail}
              end={
                <NativeSelect aria-labelledby="export-plain" value={plain} onChange={(e) => setPlain(e.target.value as typeof plain)} disabled={busy}>
                  {PLAIN_FORMATS.map((f) => (
                    <NativeSelectOption key={f.id} value={f.id}>
                      {f.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              }
            />
          )}
          <CardRow
            titleId="export-include"
            title="Include"
            detail={
              preview ? (
                <>
                  <span className="block">{carriesLine(preview)}</span>
                  {preview.dropped.map((d) => (
                    <span key={d} className="block">
                      Left out: {d}
                    </span>
                  ))}
                </>
              ) : (
                "Counting…"
              )
            }
            end={
              vaults.length > 1 ? (
                <NativeSelect aria-labelledby="export-include" value={vault} onChange={(e) => setVault(e.target.value)} disabled={busy}>
                  <NativeSelectOption value="">All vaults</NativeSelectOption>
                  {vaults.map((v) => (
                    <NativeSelectOption key={v.id} value={v.id}>
                      {v.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              ) : undefined
            }
          />
          {leftOut && (
            <CardRow
              icon="locked"
              title={leftOut}
              end={
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setChoosing(preview.left_out)}>
                  Choose
                </Button>
              }
            />
          )}
        </Card>
        {sealed ? (
          <div className="[&_input]:font-mono">
            <TextField
              id="export-password"
              label="Password for this file"
              value={password}
              onChange={(e) => {
                // Typed over, it is the person's own, and the core's copy no longer matches it.
                setPassword(e.target.value)
                setMade(null)
                setPasswordError(null)
              }}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              error={passwordError ?? undefined}
              helper="Keep it somewhere other than Lockdown. The file won't open without it."
              trailing={
                <>
                  {made !== null && <IconButton icon="copy" label="Copy" variant="ghost" size="icon-sm" onClick={() => void copy()} />}
                  <IconButton icon="renew" label="Make another" variant="ghost" size="icon-sm" onClick={() => setAnother((n) => n + 1)} />
                </>
              }
            />
          </div>
        ) : (
          <Banner tone="warning" size="compact" title="Anyone who gets this file can read every password in it." body="Delete it once the other app has it." />
        )}
        {refused}
      </div>
    </AdaptiveDialog>
  )
}

/** One protected item's "Include in exports and backups" (D121), as a switch here; on asks first. */
function IncludeRow({ item, onError }: { item: LeftOutView; onError: (words: string | null) => void }) {
  const client = useClient()
  const gate = useGate()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const change = async (next: boolean) => {
    setBusy(true)
    onError(null)
    try {
      await gate.run((g) => client.setExportOptIn(item.id, next, g))
      setOn(next)
    } catch (e) {
      onError(describeError(e))
    } finally {
      setBusy(false)
    }
  }
  return <ToggleRow label={item.title} checked={on} disabled={busy} onCheckedChange={(v) => void change(v)} />
}
