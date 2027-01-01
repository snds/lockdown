import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"

import { AdaptiveDialog, Banner, Button, Field, FieldDescription, FieldLabel, NativeSelect, NativeSelectOption } from "@unicron/ui"
import { SecretField } from "@unicron/ui/security/secret-field"

import { Card, CardDisclosure, CardRow } from "@/components/card-rows"
import { describeError, useClient } from "@/core/client"
import { encodeSecret } from "@/core/secret-bytes"
import type { Chosen, ImportFormatView, ImportPreview, ImportReport } from "@/core/types"
import { useVaults } from "@/features/organization/vaults-context"
import { count, countName } from "@/lib/format"

import { AUTO, appAsked, confirmWords, doneTitle, factRows, keeping, kindName, kindsInOrder, passwordAsked, previewTitle, restoreOverline } from "./import-model"

interface ImportWizardProps {
  open: boolean
  /** A file dropped on the window. Without one, opening asks for it in the computer's own dialog. */
  dropped?: Chosen | null
  /** Restore one of the backup folder's files instead of picking one. */
  restore?: string | null
  /** When that backup was made (seconds), for the overline `Restore · Nov 13, 09:00`. */
  restoreMadeAt?: number | null
  onClose: () => void
  onImported: (report: ImportReport) => void
  /** The format to read the file as (the first run's list picks one); the core tells otherwise. */
  initialFormat?: string
  /** Where the host can open Health's duplicates. Left out (the first run), the last step has no such row. */
  onFindDuplicates?: () => void
}

type Step = "reading" | "app" | "refused" | "password" | "preview" | "done"

/**
 * Import (the approved board, D1070): choose the file, and the next thing
 * you see is what is in it. Its password is asked only when it has one,
 * and which app it came from only when the core can't tell. The shell
 * reads the file; this window gets its name, and counts and words, never a
 * value. The password goes to the core once, as bytes. The last step
 * offers to delete a file that anyone could read. A restore starts from a
 * backup in the backup folder and opens it with the key kept on this
 * computer, or its password.
 */
export function ImportWizard({ open, dropped = null, restore = null, restoreMadeAt = null, onClose, onImported, initialFormat, onFindDuplicates }: ImportWizardProps) {
  const client = useClient()
  const { vaults } = useVaults()
  const [formats, setFormats] = useState<ImportFormatView[]>([])
  const [format, setFormat] = useState(initialFormat ?? AUTO)
  const [file, setFile] = useState<Chosen | null>(null)
  const [vault, setVault] = useState("")
  // Nothing shows until the file is chosen: the computer's own dialog is the first step.
  const [step, setStep] = useState<Step | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  // The field is controlled (unicron gap: SecretField's edit mode has no uncontrolled form); it is cleared after every try and on close.
  const [password, setPassword] = useState("")
  const [hadPassword, setHadPassword] = useState(false)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)
  const [deleted, setDeleted] = useState(false)
  const [duplicates, setDuplicates] = useState(0)

  const close = () => {
    if (preview && step !== "done") void client.importCancel().catch(() => {})
    setStep(null)
    setFormat(initialFormat ?? AUTO)
    setFile(null)
    setVault("")
    setBusy(false)
    setError(null)
    setPasswordError(null)
    setPassword("")
    setHadPassword(false)
    setPreview(null)
    setReport(null)
    setDeleted(false)
    setDuplicates(0)
    onClose()
  }

  /** Asks the core what the file holds, with its own password when one was typed. */
  const check = async (from: Chosen | null, as: string, typed?: number[]) => {
    setBusy(true)
    setError(null)
    setPasswordError(null)
    try {
      const p = restore ? await client.backupRestorePreview(restore, typed) : await client.importPreview({ file: from!.token, format: as, password: typed, vault: vault || null })
      setHadPassword(typed !== undefined)
      setPreview(p)
      setStep("preview")
    } catch (e) {
      const asked = passwordAsked(e)
      if (asked) {
        setStep("password")
        setPasswordError(asked === "wrong" ? "That password didn't open the file. Try again." : null)
      } else if (appAsked(e)) {
        client.importFormats().then(setFormats).catch(() => setFormats([]))
        setFormat("")
        setStep("app")
      } else {
        setStep("refused")
        setError(describeError(e))
      }
    } finally {
      typed?.fill(0)
      setPassword("")
      setBusy(false)
    }
  }

  const choose = async () => {
    try {
      const chosen = await client.importChoose()
      if (!chosen) {
        // Closing the computer's dialog closes Import, or stays on what was there.
        if (step === null) close()
        return
      }
      setFile(chosen)
      setStep("reading")
      await check(chosen, initialFormat ?? AUTO)
    } catch (e) {
      setStep("refused")
      setError(describeError(e))
    }
  }

  // Opening starts it once: on the backup, on the dropped file, or by asking for one.
  const started = useRef(false)
  useEffect(() => {
    if (!open) {
      started.current = false
      return
    }
    if (started.current) return
    started.current = true
    if (restore || dropped) {
      setFile(dropped)
      setStep("reading")
      void check(dropped, initialFormat ?? AUTO)
    } else void choose()
  })

  const unlock = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (password) void check(file, format || AUTO, encodeSecret(password))
  }

  const move = async (to: string) => {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      setPreview(await client.importInto(preview.token, to || null))
      setVault(to)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  const commit = async () => {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      const r = await client.importCommit(preview.token)
      setReport(r)
      setStep("done")
      onImported(r)
      if (onFindDuplicates && !restore) {
        client
          .duplicates()
          .then((groups) => setDuplicates(groups.length))
          .catch(() => {})
      }
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  const deleteFile = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await client.importDeleteFile(file.token)
      setDeleted(true)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  const refused = error && <Banner tone="critical" size="compact" title={error} />
  const cancel = (
    <Button type="button" variant="ghost" onClick={close}>
      Cancel
    </Button>
  )

  let title: ReactNode = restore ? "Opening the backup" : "Reading the file"
  let footer: ReactNode = cancel
  let body: ReactNode = (
    <p role="status" className="type-body text-text-secondary">
      {file?.name ?? "One moment…"}
    </p>
  )

  if (step === "refused") {
    title = restore ? "This backup didn't open" : "This file didn't open"
    body = refused
    footer = restore ? (
      <Button onClick={close}>Close</Button>
    ) : (
      <>
        {cancel}
        <Button onClick={() => void choose()} loading={busy}>
          Choose another file
        </Button>
      </>
    )
  } else if (step === "app") {
    const how = formats.find((f) => f.id === format)?.how
    title = "Which app is this from?"
    body = (
      <Field>
        <FieldLabel htmlFor="import-app">App</FieldLabel>
        <NativeSelect id="import-app" value={format} onChange={(e) => setFormat(e.target.value)} disabled={busy}>
          <NativeSelectOption value="" disabled>
            Choose one
          </NativeSelectOption>
          {formats.map((f) => (
            <NativeSelectOption key={f.id} value={f.id}>
              {f.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {how && <FieldDescription>{how}</FieldDescription>}
      </Field>
    )
    footer = (
      <>
        {cancel}
        <Button onClick={() => void check(file, format)} loading={busy} disabled={!format}>
          Open
        </Button>
      </>
    )
  } else if (step === "password") {
    title = restore ? "This backup has a password" : "This file has a password"
    body = (
      <form id="import-password" onSubmit={unlock} aria-label="Unlock the file">
        <SecretField
          mode="edit"
          id="import-password-field"
          label={restore ? "Backup password" : `Password for ${file?.name ?? "the file"}`}
          name="password"
          value={password}
          onChange={setPassword}
          disabled={busy}
          autoComplete="off"
          error={passwordError ?? undefined}
          description={restore ? "The one you chose when you turned backups on." : "The one you set when you exported it."}
        />
      </form>
    )
    footer = (
      <>
        {cancel}
        <Button type="submit" form="import-password" loading={busy} disabled={!password}>
          Open
        </Button>
      </>
    )
  } else if (step === "preview" && preview) {
    const notes = [...preview.problems, ...preview.item_notes]
    const facts = factRows(preview)
    title = previewTitle(preview, restore !== null)
    body = (
      <div className="flex flex-col gap-5">
        {preview.total > 0 && (
          <Card label="What's in it">
            {kindsInOrder(preview).map((k) => (
              <CardRow key={k.kind} title={kindName(k)} end={<span aria-label={countName(k.count, "item")}>{count(k.count)}</span>} />
            ))}
            {preview.attachments > 0 && <CardRow title="Attachments" end={count(preview.attachments)} />}
          </Card>
        )}
        {!restore && keeping(preview) > 0 && vaults.length > 1 && (
          <Card>
            <CardRow
              titleId="import-into"
              title="Import into"
              detail="Folders come along too"
              end={
                <NativeSelect aria-labelledby="import-into" value={vault} onChange={(e) => void move(e.target.value)} disabled={busy}>
                  {vaults.map((v) => (
                    <NativeSelectOption key={v.id} value={v.primary ? "" : v.id}>
                      {v.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              }
            />
          </Card>
        )}
        {(facts.length > 0 || notes.length > 0) && (
          <Card label="Good to know">
            {facts.map((f) => (
              <CardRow key={f.id} title={f.title} detail={f.detail} />
            ))}
            {notes.length === 1 && <CardRow title="What can't come along" detail={notes[0]} />}
            {notes.length > 1 && (
              <CardDisclosure title="What can't come along" detail={`${count(notes.length)} things`}>
                <ul role="list" className="flex flex-col gap-2 type-caption text-text-secondary">
                  {notes.map((n, i) => (
                    <li key={`${i}-${n}`}>{n}</li>
                  ))}
                </ul>
              </CardDisclosure>
            )}
          </Card>
        )}
        {refused}
      </div>
    )
    footer =
      keeping(preview) === 0 ? (
        <Button onClick={close}>Close</Button>
      ) : (
        <>
          {cancel}
          <Button onClick={() => void commit()} loading={busy}>
            {confirmWords(preview, restore !== null)}
          </Button>
        </>
      )
  } else if (step === "done" && report) {
    // Only a file anyone could read: one that opened with a password is no danger on disk.
    const risky = file !== null && !hadPassword
    title = <span role="status">{doneTitle(report)}</span>
    body =
      risky || duplicates > 0 || error ? (
        <div className="flex flex-col gap-5">
          <Card>
            {risky &&
              (deleted ? (
                <CardRow icon="checkmark" title={<span role="status">{file.name} is deleted</span>} />
              ) : (
                <CardRow
                  icon="warning"
                  needsYou
                  title={`Delete ${file.name}`}
                  detail="Anyone who finds it can read your passwords"
                  end={
                    <Button size="sm" onClick={() => void deleteFile()} loading={busy}>
                      Delete file
                    </Button>
                  }
                />
              ))}
            {duplicates > 0 && (
              <CardRow
                icon="copy"
                title={`${count(duplicates)} ${duplicates === 1 ? "login looks" : "logins look"} saved twice`}
                detail="Same site and username"
                end={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      close()
                      onFindDuplicates?.()
                    }}
                  >
                    Review
                  </Button>
                }
              />
            )}
          </Card>
          {refused}
        </div>
      ) : null
    footer = (
      <Button variant={risky && !deleted ? "ghost" : "default"} onClick={close}>
        Done
      </Button>
    )
  }

  return (
    <AdaptiveDialog
      open={open && step !== null}
      onOpenChange={(o) => !o && !busy && close()}
      size="form"
      closeOnOutsideClick={false}
      overline={restore ? restoreOverline(restoreMadeAt) : undefined}
      title={title}
      footer={footer}
    >
      {body}
    </AdaptiveDialog>
  )
}
