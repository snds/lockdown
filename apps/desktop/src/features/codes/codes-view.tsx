import { useMemo, useState, type FormEvent, type ReactNode } from "react"

import {
  AdaptiveDialog,
  AppFramePageHead,
  Button,
  EmptyState,
  Field,
  FieldDescription,
  FieldLabel,
  IconButton,
  NativeSelect,
  NativeSelectOption,
  SearchField,
  Skeleton,
  TextField,
  useAppFrame,
} from "@unicron/ui"
import { SecretField } from "@unicron/ui/security/secret-field"

import { notify } from "@/app/notify"
import { useHasPageBar, usePageHead } from "@/app/page-head"
import { FullScreenEntry } from "@/components/full-screen-entry"
import { PageBar } from "@/components/master-detail"
import { describeError, useClient } from "@/core/client"
import type { ItemSummary } from "@/core/types"
import { ClockSkew } from "@/features/bridges/clock"
import { ScanDialog } from "@/features/scan/scan-dialog"

import { CodeCard } from "./code-card"
import { codeKey, useCodes } from "./use-codes"

interface CodesViewProps {
  /** The vault's rows, so the add form can offer the Logins to put a code inside. */
  rows: ItemSummary[]
  onChanged: () => void
  /** Opens the item a code belongs to (a code's ⋯ → Open item). Left out, that row is not offered. */
  onOpenItem?: (itemId: string) => void
}

/** How many placeholders show while the codes load. */
const LOADING = 3

/**
 * Codes as a page (the approved Codes board, D1060): every code item and
 * every code inside a Login, a card each, or a row each on a phone. Beside
 * the whole sidebar the page has one bar: its name, the filter, and "Add a
 * code"; narrower, the same controls stand in its head. A phone adds a code
 * from the create button's "One-time code" and finds one through Search, so
 * its head has the TV sign-in alone. Nothing here holds a seed: the core
 * hands over values and timing only (D102).
 */
export function CodesView({ rows, onChanged, onOpenItem }: CodesViewProps) {
  const { codes, error, now, expiresAt, reload } = useCodes(true)
  const frame = useAppFrame()
  const barred = useHasPageBar()
  const [query, setQuery] = useState("")
  const [adding, setAdding] = useState(false)
  const [scanning, setScanning] = useState(false)

  const total = codes?.length ?? 0
  const searchable = !frame.phone && total > 0
  const q = searchable ? query.trim() : ""
  const shown = useMemo(() => {
    if (!codes) return []
    const words = q.toLowerCase()
    if (!words) return codes
    return codes.filter((c) => [c.title, c.issuer ?? "", c.account ?? ""].some((s) => s.toLowerCase().includes(words)))
  }, [codes, q])
  const guarded = useMemo(() => new Set(rows.filter((r) => r.crown_jewel).map((r) => r.id)), [rows])

  const layout = frame.phone ? "row" : "card"
  const rail = frame.layout === "rail"
  const add = () => setAdding(true)
  const tv = <IconButton label="Sign in TV" icon="screen" variant="ghost" onClick={() => setScanning(true)} />
  const filter = searchable && (
    <div className="w-55 max-w-full">
      <SearchField aria-label="Filter codes" placeholder="Filter codes" value={query} onValueChange={setQuery} />
    </div>
  )
  // An empty page offers it once, in the middle.
  const addButton = total > 0 && (
    <Button variant="secondary" onClick={add}>
      Add a code
    </Button>
  )
  const actions = frame.phone ? (
    tv
  ) : (
    <>
      {filter}
      {tv}
      {addButton}
    </>
  )
  const head = usePageHead({ title: "Codes", actions: rail ? undefined : actions })
  const fromShell = usePageHead({ title: "Codes" })

  return (
    <div className="flex flex-col gap-6">
      {barred ? (
        <>
          <PageBar title="Codes">
            {filter}
            <span className="flex items-center">
              {fromShell.actions}
              {tv}
            </span>
            {addButton}
          </PageBar>
          {fromShell.below}
        </>
      ) : (
        <AppFramePageHead size={head.size} title={head.title} actions={head.actions} below={head.below} gap={head.gap} />
      )}
      {/* A phone on its side draws the head collapsed, without its actions (doc 88 §5): they stand here instead. */}
      {rail && <div className="flex gap-2">{actions}</div>}
      <ClockSkew />
      {error && <EmptyState tone="critical" title="Codes didn't load." body={error} actionLabel="Try again" onAction={reload} />}
      {!codes && !error && (
        <CodeGrid phone={frame.phone} busy>
          {Array.from({ length: LOADING }, (_, i) => (
            <li key={i} className={layout === "card" ? "rounded-xl p-4 rule-box" : "px-4 py-3"}>
              <div className="grid h-20">
                <Skeleton />
              </div>
            </li>
          ))}
        </CodeGrid>
      )}
      {codes && total === 0 && <EmptyState title="No codes yet." body="Add one from the set-up link a site gives you." actionLabel="Add a code" onAction={add} />}
      {codes && total > 0 && shown.length === 0 && <EmptyState title={`No code for ${q}.`} />}
      {shown.length > 0 && (
        <CodeGrid phone={frame.phone}>
          {shown.map((c) => (
            <li key={codeKey(c)} className="flex min-w-0 flex-col">
              <CodeCard view={c} now={now} expiresAt={expiresAt[codeKey(c)] ?? null} guarded={guarded.has(c.item_id)} layout={layout} onOpenItem={onOpenItem} />
            </li>
          ))}
        </CodeGrid>
      )}
      <AddCodeDialog
        open={adding}
        logins={rows.filter((r) => r.kind === "login" && r.state === "live")}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false)
          reload()
          onChanged()
        }}
      />
      <ScanDialog open={scanning} onOpenChange={setScanning} onNotice={(t) => void notify(t)} />
    </div>
  )
}

/**
 * The codes as one list, an item a code (review R7): cards at least 300 wide,
 * so a code never breaks over two lines. A phone's rows run edge to edge, out
 * of the 16 the frame keeps round the page, with a hairline between.
 */
function CodeGrid({ phone, busy, children }: { phone: boolean; busy?: boolean; children: ReactNode }) {
  return (
    <ul role="list" aria-label={busy ? "Loading codes" : "One-time codes"} aria-busy={busy || undefined} className={phone ? "-mx-4 flex flex-col *:not-first:rule-t" : "grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3"}>
      {children}
    </ul>
  )
}

/**
 * Add a code (brief C1): a Form. The set-up link in a SecretField (it holds
 * the code's secret, so it stays masked), where to keep it, and a title for
 * its own item. A link the core refuses shows the core's sentence. Adding by
 * camera is not built (review R5, W11): the words say "paste". Opened from
 * "Add a code" on a desktop's Codes head and from the create menu's "One-time
 * code" at every width (Lockdown 2), so that row lands on the paste form,
 * never the empty editor.
 */
export function AddCodeDialog({ open, logins, onClose, onAdded }: { open: boolean; logins: ItemSummary[]; onClose: () => void; onAdded: () => void }) {
  const client = useClient()
  const phone = useAppFrame().phone
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uri, setUri] = useState("")
  const [into, setInto] = useState("")
  const [title, setTitle] = useState("")
  const clear = () => {
    setUri("")
    setInto("")
    setTitle("")
    setError(null)
  }
  const close = () => {
    clear()
    onClose()
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!uri.trim()) {
      setError("Paste the set-up link first.")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await client.addCode({ uri: uri.trim(), title: (!into && title.trim()) || undefined, into: into || undefined })
      clear()
      onAdded()
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }
  const form = (
    <form id="add-code" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <SecretField
        mode="edit"
        label="Set-up link"
        name="uri"
        mono
        value={uri}
        onChange={setUri}
        autoComplete="off"
        placeholder="otpauth://totp/…"
        description="Paste the otpauth:// or steam:// link the site gave you."
        error={error ?? undefined}
      />
      <Field>
        <FieldLabel htmlFor="code-into">Keep it</FieldLabel>
        <NativeSelect id="code-into" name="into" value={into} onChange={(e) => setInto(e.currentTarget.value)}>
          <NativeSelectOption value="">As its own item</NativeSelectOption>
          {logins.map((l) => (
            <NativeSelectOption key={l.id} value={l.id}>
              Inside {l.title || l.site}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription>A code usually belongs to the login it protects.</FieldDescription>
      </Field>
      {!into && <TextField label="Title" name="title" autoComplete="off" value={title} onChange={(e) => setTitle(e.currentTarget.value)} helper="Left empty, the issuer and account are used." />}
    </form>
  )
  // On a phone the whole screen with the checkmark, as every form there (briefs 3.5, C1); a dialog on a desktop.
  if (phone)
    return (
      <FullScreenEntry open={open} onClose={close} title="Add a code" primary="Add" formId="add-code" busy={busy}>
        {form}
      </FullScreenEntry>
    )
  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(o) => !o && close()}
      size="form"
      title="Add a code"
      closeOnOutsideClick={false}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="add-code" loading={busy}>
            Add
          </Button>
        </>
      }
    >
      {form}
    </AdaptiveDialog>
  )
}
