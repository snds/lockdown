import { useMemo, useState, type FormEvent } from "react"

import {
  AdaptiveDialog,
  AdaptiveMenu,
  AdaptiveMenuItem,
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  DigitGroups,
  EmptyState,
  FieldRow,
  FloatButton,
  IconButton,
  ListRow,
  OverflowMenu,
  QrCode,
  SectionHeader,
  TextField,
  useAppFrame,
  useViewport,
} from "@unicron/ui"

import { useDetailBottomRow, useDetailTopBarHandUp } from "@/app/detail-bottom-row"
import { WaitingOnYou } from "@/app/needs-you"
import { describeError } from "@/core/client"
import type { VaultView } from "@/core/types"
import { count } from "@/lib/format"
import { PhraseIncomingList, SayPhrase } from "@/features/depth/key-check"

import { CompareCodes } from "./compare-codes"
import { RESET_HINT } from "./key-resets-words"
import { personLine } from "./people-words"
import { useSharingClient, type ContactView, type KeyResetView, type SharingOverview } from "./sharing-client"
import { ShareList, SharingPanes, paneHeading } from "./sharing-panes"

/** What every control that needs the server says while there is none (brief S1, #37). */
export const OFFLINE_REASON = "Needs the server. You're offline."

interface PeopleTabProps {
  overview: SharingOverview
  vaults: VaultView[]
  /** The person open, by account id. */
  selected: string | null
  onSelect: (account: string | null) => void
  onChanged: () => void
  onNotice: (text: string) => void
  onInvite: () => void
  /** Sharing → Vaults, to give a person one. Left out where there is no such tab (the web vault). */
  onOpenVaults?: () => void
}

/**
 * Sharing → People (the approved Sharing board, D1061): everyone you share
 * with, a row each: what they can open, and ⋯. Pressing a row opens the
 * person, with their fingerprint to compare and the ways to share and to
 * forget them. Comparing is there for extra certainty, never in the way
 * (Sean's rule).
 *
 * Looking someone up (`InviteDialog`) checks their keys against the
 * server's key-transparency log before anything is pinned
 * (docs/plan/18-sharing.md §3). When a pinned person's keys change, nothing
 * of theirs is taken until you accept it (`KeyChanges`, D1068).
 */
export function PeopleTab({ overview, vaults, selected, onSelect, onChanged, onNotice, onInvite, onOpenVaults }: PeopleTabProps) {
  const sharing = useSharingClient()
  const [comparing, setComparing] = useState<ContactView | null>(null)
  const [forgetting, setForgetting] = useState<ContactView | null>(null)
  const open = overview.contacts.find((c) => c.account_id === selected) ?? null
  const reset = open ? (overview.resets ?? []).find((r) => r.account_id === open.account_id) : undefined
  return (
    <>
      <SharingPanes
        name="People"
        backLabel="People"
        onBack={() => onSelect(null)}
        list={
          <>
            <WaitingOnYou />
            <PhraseIncomingList online={overview.online} onVerified={onChanged} />
            {overview.contacts.length === 0 ? (
              <EmptyState size="sm" title="Nobody yet." body="Invite someone to share with them, or to name them an emergency contact." actionLabel="Invite someone" onAction={onInvite} />
            ) : (
              <ShareList label="People">
                {overview.contacts.map((c) => (
                  <ListRow
                    key={c.account_id}
                    role="listitem"
                    title={c.login}
                    meta={personLine(c.account_id, c.login, overview, vaults)}
                    leading={
                      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-surface-selected text-xs font-semibold text-text-body">
                        {c.login.charAt(0).toUpperCase()}
                      </span>
                    }
                    onClick={() => onSelect(c.account_id)}
                    action={
                      <AdaptiveMenu title={c.login} align="end" trigger={<IconButton label={`More for ${c.login}`} icon="overflow-menu--horizontal" variant="ghost" size="icon-sm" />}>
                        {!c.verified && <AdaptiveMenuItem onSelect={() => setComparing(c)}>Compare codes</AdaptiveMenuItem>}
                        <AdaptiveMenuItem variant="destructive" onSelect={() => setForgetting(c)}>
                          Forget
                        </AdaptiveMenuItem>
                      </AdaptiveMenu>
                    }
                  />
                ))}
              </ShareList>
            )}
          </>
        }
        detail={
          open ? (
            <PersonDetail
              key={open.account_id}
              contact={open}
              line={personLine(open.account_id, open.login, overview, vaults)}
              reset={reset}
              online={overview.online && !overview.paused}
              offline={!overview.online}
              onCompare={() => setComparing(open)}
              onShare={onOpenVaults}
              onForget={() => setForgetting(open)}
              onChanged={onChanged}
            />
          ) : null
        }
      />
      <ForgetPerson
        contact={forgetting}
        onClose={() => setForgetting(null)}
        onForgotten={(c) => {
          onNotice(`Forgot ${c.login} on this device`)
          onSelect(null)
          onChanged()
        }}
      />
      <CompareCodes
        who={comparing}
        description="For extra certainty, check these numbers match the ones on their device, in person or on a call."
        onClose={() => setComparing(null)}
        onMatch={async (code) => {
          const c = await sharing.verify(comparing!.account_id, code)
          setComparing(null)
          onNotice(`The codes match: ${c.login} is verified`)
          onChanged()
        }}
        onDiffer={() => onNotice(`Not verified. Ask ${comparing!.login} before you share more with them`)}
      />
    </>
  )
}

/**
 * "Invite someone": their sign-in, and the server's log checked before they
 * are added. Your own code is beside it on the page, for when they compare.
 */
export function InviteDialog({ open, online, paused, onClose, onFound }: { open: boolean; online: boolean; paused: boolean; onClose: () => void; onFound: (c: ContactView) => void }) {
  const sharing = useSharingClient()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => {
    setError(null)
    onClose()
  }
  const lookup = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const login = String(new FormData(e.currentTarget).get("login") ?? "").trim()
    if (!login) return
    setError(null)
    setBusy(true)
    try {
      onFound(await sharing.lookup(login))
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(o) => !o && close()}
      size="question"
      title="Invite someone"
      description="They need an account on the same server as you."
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="invite-someone" disabled={!online || paused} loading={busy}>
            Look up
          </Button>
        </>
      }
    >
      <form id="invite-someone" aria-label="Invite someone" onSubmit={(e) => void lookup(e)}>
        <TextField label="Their sign-in" name="login" type="email" autoComplete="off" placeholder="name@example.com" error={error ?? undefined} disabled={!online} disabledReason={!online ? OFFLINE_REASON : undefined} />
      </form>
    </AdaptiveDialog>
  )
}

/** Your own fingerprint, to read out or send when someone compares with you. */
export function YourCodeDialog({ open, overview, onClose, onCopy }: { open: boolean; overview: SharingOverview; onClose: () => void; onCopy?: () => Promise<void> }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!onCopy) return
    await onCopy()
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }
  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      size="question"
      title="Your code"
      description="Read this out, or send it, when someone compares codes with you."
      footer={
        <>
          {onCopy && (
            <Button type="button" variant="ghost" onClick={() => void copy().catch(() => undefined)}>
              {copied ? "Copied" : "Copy"}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-start gap-4">
        <QrCode value={overview.fingerprint_qr} label="QR code of your fingerprint, for someone comparing with you" />
        <DigitGroups value={overview.fingerprint} size="md" label="Your fingerprint" />
        <span role="group" aria-label="Your code to paste" className="type-code-inline max-w-full break-all text-text-secondary select-all">
          {overview.fingerprint_qr}
        </span>
      </div>
    </AdaptiveDialog>
  )
}

/** Forgetting someone asks first. */
function ForgetPerson({ contact, onClose, onForgotten }: { contact: ContactView | null; onClose: () => void; onForgotten: (c: ContactView) => void }) {
  const sharing = useSharingClient()
  const [error, setError] = useState<string | null>(null)
  return (
    <ConfirmDialog
      open={contact !== null}
      onOpenChange={(o) => {
        if (!o) {
          setError(null)
          onClose()
        }
      }}
      title={`Forget ${contact?.login ?? ""}?`}
      description="Their pinned keys are dropped from this device. What you already share with them stays shared; remove them from a vault to stop that. Looking them up again pins whatever keys the log has then."
      confirmLabel="Forget"
      tone="destructive"
      error={error ?? undefined}
      onConfirm={async () => {
        if (!contact) return
        try {
          await sharing.forget(contact.account_id)
          onForgotten(contact)
        } catch (e) {
          setError(describeError(e))
          throw e
        }
      }}
    />
  )
}

/**
 * One person: what they can open, their fingerprint and devices, what
 * support needs under Details, and what you can do: share a vault, compare
 * (optional), and forget. On a phone Share a vault sits at the end of the
 * bottom row; the rest are in the top bar's ⋯.
 */
function PersonDetail({ contact, line, reset, online, offline, onCompare, onShare, onForget, onChanged }: {
  contact: ContactView
  line: string
  reset?: KeyResetView
  /** The server can be used now: online, and no split view pausing look-ups. */
  online: boolean
  offline: boolean
  onCompare: () => void
  onShare?: () => void
  onForget: () => void
  onChanged: () => void
}) {
  const frame = useAppFrame()
  const stacked = useViewport().widthClass === "compact"
  const [phrase, setPhrase] = useState(false)
  const reason = offline ? OFFLINE_REASON : undefined
  const compare = !contact.verified
  // The phone's chrome: Share a vault at the end of the bottom row, with its word; the rest behind ⋯.
  const end = useMemo(() => (onShare ? <FloatButton label="Share a vault" icon="user--follow" kind="primary" size="l" extended onClick={onShare} /> : undefined), [onShare])
  const inRow = useDetailBottomRow({ end })
  const more = useMemo(
    () => (
      <OverflowMenu label={`More actions for ${contact.login}`} trigger={<FloatButton label={`More actions for ${contact.login}`} icon="overflow-menu--horizontal" size="l" />}>
        {compare && <AdaptiveMenuItem onSelect={onCompare}>Compare codes</AdaptiveMenuItem>}
        {!contact.verified && online && <AdaptiveMenuItem onSelect={() => setPhrase(true)}>Check with a phrase</AdaptiveMenuItem>}
        <AdaptiveMenuItem variant="destructive" onSelect={onForget}>
          Forget
        </AdaptiveMenuItem>
      </OverflowMenu>
    ),
    [contact.login, contact.verified, compare, online, onCompare, onForget],
  )
  const inTopBar = useDetailTopBarHandUp(frame.phone ? more : null)
  return (
    <div className="flex flex-col gap-6">
      {paneHeading(null, contact.login, line)}
      {reset && <Banner tone="info" size="compact" icon="user--follow" title="Waiting on you." body={RESET_HINT} />}
      <div className="flex flex-col">
        <FieldRow size={stacked ? "stacked" : "default"} label="Fingerprint" rule="none" badge={contact.verified ? <Badge tone="success">Compared</Badge> : <Badge>Not compared</Badge>}>
          <DigitGroups value={contact.fingerprint} size="sm" label={`${contact.login}'s fingerprint`} />
        </FieldRow>
        <FieldRow size={stacked ? "stacked" : "default"} label="Devices">
          {count(contact.devices)}
        </FieldRow>
      </div>
      {(!inRow || !inTopBar) && (
        <div className="flex flex-wrap items-start gap-2">
          {onShare && !inRow && (
            <Button type="button" onClick={onShare}>
              Share a vault
            </Button>
          )}
          {compare && !inTopBar && (
            <Button type="button" variant="secondary" onClick={onCompare}>
              Compare codes
            </Button>
          )}
          {!inTopBar && !contact.verified && (
            <Button type="button" variant="secondary" disabled={!online} disabledReason={reason} onClick={() => setPhrase(true)}>
              Check with a phrase
            </Button>
          )}
          {!inTopBar && (
            <Button type="button" variant="ghost-destructive" onClick={onForget}>
              Forget
            </Button>
          )}
        </div>
      )}
      <SectionHeader title="Details" collapsible summary={`Log entry ${contact.log_index}`}>
        <div className="flex flex-col">
          <FieldRow size={stacked ? "stacked" : "default"} label="Log entry" rule="none">
            {String(contact.log_index)}
          </FieldRow>
          <FieldRow size={stacked ? "stacked" : "default"} label="Account">
            {contact.account_id}
          </FieldRow>
          <FieldRow size={stacked ? "stacked" : "default"} label="Quantum-safe keys">
            {contact.post_quantum ? "Yes" : "No"}
          </FieldRow>
        </div>
      </SectionHeader>
      <SayPhrase login={contact.login} open={phrase} onClose={() => setPhrase(false)} onVerified={onChanged} />
    </div>
  )
}
