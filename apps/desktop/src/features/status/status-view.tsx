import { useState, type ReactNode } from "react"

import { Banner, Button, FieldRow, FieldRowAction, FieldRowValue, MetaItem, MetaList, SectionHeader, StatusOrb } from "@unicron/ui"

import { BannerSlot, useBanner } from "@/app/banners"
import { usePlaces } from "@/app/places"
import { describeError, isSignInNeeded, useClient } from "@/core/client"
import { decodeAndWipe } from "@/core/secret-bytes"
import type { OncePage as OncePageData, Status, TransparencyView } from "@/core/types"
import { AccountDialog } from "@/features/account/account-dialog"
import { SplitWarning } from "@/features/server/server-checks"
import { mirrorLine, splits } from "@/features/server/server-words"
import { FactsCard, SaveError, useFactSize, useGroupLevel } from "@/features/settings/setting-rows"
import { hostOf } from "@/features/unlock/first-run-client"
import { ItemFold } from "@/features/vault/item-card"
import { ageWords, count, momentWords } from "@/lib/format"

import { OncePage, type ShownPage } from "./once-page"

interface StatusViewProps {
  status: Status
  onStatus: (status: Status) => void
  onNotice: (text: string) => void
}

/** "Until tomorrow at 02:00": when this device's session runs out. */
export function sessionUntil(secs: number, nowSecs?: number): string {
  return `Until ${momentWords(secs, nowSecs)}`
}

/** The public log's value: when this device last verified the server's log (D78, D79), and whether the servers that copy it agree. */
export function logValue(view: TransparencyView | null, nowSecs?: number): string {
  if (!view?.checked_at) return "Not checked yet. The next sync checks it."
  const mirrors = view.mirrors ?? []
  const agree = mirrors.filter((c) => c.state === "agrees").length
  const others = mirrors.length === 0 ? "" : agree === mirrors.length ? " Other servers agree." : ` ${agree} of ${mirrors.length} other servers agree.`
  return `Checked ${momentWords(view.checked_at, nowSecs)}.${others}`
}

/**
 * Settings, Status (the approved Status board, D1063; brief T4): proves
 * "locked, even from us" (D95) on demand, says whether sync is healthy, and
 * keeps support's facts one step away. Top to bottom:
 *
 * - The one critical Banner: this device must sign in again (the shell's),
 *   was revoked (no sign-in), or the split view in D328's whole sentence.
 * - One sentence for the whole page, "Everything checks out. Last checked
 *   today at 09:40.", with Sync now and Check now. A failed check is a
 *   critical Banner in the core's words.
 * - Locked, even from us: one row a proof, with a green tick and Verified.
 *   Green is for this alone.
 * - Account and sync, or for a local account one line and Set up sync. No
 *   account: one sentence, Register and Sign in.
 * - This device, with the way to Devices.
 * - Details, shut: the ids, folders, hashes and log numbers (R14), and the
 *   records held back until they verify (D574).
 */
export function StatusView({ status, onStatus, onNotice }: StatusViewProps) {
  const client = useClient()
  const { go } = usePlaces()
  const { critical } = useBanner()
  const size = useFactSize()
  const level = useGroupLevel()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"register" | "login" | null>(null)
  /** Why the server wouldn't renew this device's session, when a sync just said so. */
  const [signIn, setSignIn] = useState<string | null>(null)
  const [once, setOnce] = useState<ShownPage | null>(null)
  /** The core's words when the last sync stopped at the server's log; cleared by a sync that passed. */
  const [syncRefusal, setSyncRefusal] = useState<string | null>(null)
  const [details, setDetails] = useState(false)
  /** What the last Check now said: a pass's lines go under Details, a failure's words in a Banner. */
  const [audit, setAudit] = useState<{ ok: boolean; lines: string[]; at: number } | null>(null)
  const showOnce = (page: OncePageData) => setOnce({ title: "Your recovery kit", lines: page.lines, text: page.page.length ? decodeAndWipe(page.page) : null })

  const run = async (name: string, action: () => Promise<string[] | void>) => {
    setBusy(name)
    setError(null)
    try {
      const lines = await action()
      onStatus(await client.status())
      if (lines && lines.length) onNotice(lines.join(" "))
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(null)
    }
  }

  const syncNow = () =>
    run("sync", async () => {
      try {
        const outcome = await client.sync()
        setSyncRefusal(null)
        return outcome.lines
      } catch (e) {
        if (isSignInNeeded(e) && e.detail !== "revoked") {
          // Only the password helps: ask for it, saying why.
          setSignIn(e.message)
          setDialog("login")
        } else if (!isSignInNeeded(e)) setSyncRefusal(describeError(e))
        // A revoked device: the password doesn't help either; the Banner says so (docs/plan/35-revoke-split.md §1).
        return
      }
    })

  const checkNow = () =>
    run("audit", async () => {
      try {
        setAudit({ ok: true, lines: await client.audit(), at: Date.now() / 1000 })
      } catch (e) {
        setAudit({ ok: false, lines: [describeError(e)], at: Date.now() / 1000 })
      }
    })

  const signInNow = (why: string | null) => {
    setSignIn(why)
    setDialog("login")
  }

  // The local account the app keeps itself has no server words on screen
  // (docs/plan/39-first-run.md §1.8): its proofs are this computer's.
  const local = status.account?.local === true
  const account = local ? null : status.account
  const view = account?.transparency ?? null
  const mirrors = view?.mirrors ?? []
  const split = splits(mirrors).length > 0
  const revoked = account?.sign_in?.reason === "revoked"
  const agree = !split && mirrors.every((c) => c.state === "agrees")

  // One critical Banner (cross-app §1, channel 4). A revoked device: the
  // core's sentence and no sign-in. A split the mirrors caught: D328's
  // whole sentence here, in place of the shell's short one. Otherwise the
  // shell's Banner for Status, or, where no shell holds one (a test, an
  // embed), this screen's own sign-in Banner.
  let top: ReactNode = null
  if (revoked) top = <Banner tone="critical" title="This device can't sync" body={account?.sign_in?.message} />
  else if (split && (critical === null || critical.kind === "split")) top = <SplitWarning checks={mirrors} />
  else if (critical !== null) top = <BannerSlot place="status" />
  else if (account?.sign_in)
    top = (
      <Banner
        tone="critical"
        title="Lockdown isn't syncing"
        body={account.sign_in.message}
        action={
          <Button variant="secondary" size="sm" onClick={() => signInNow(account.sign_in?.message ?? null)}>
            Sign in
          </Button>
        }
      />
    )

  const kit = status.recovery !== "none"
  const passed = (account !== null || local) && kit && (local || (!!view?.checked_at && agree))
  const checkedAt = audit?.ok ? audit.at : (view?.checked_at ?? null)
  const summary =
    split || (audit && !audit.ok)
      ? "Something doesn't check out."
      : passed
        ? `Everything checks out.${checkedAt ? ` Last checked ${momentWords(checkedAt)}.` : ""}`
        : "Not everything is checked yet."
  return (
    <div className="flex flex-col gap-6">
      {top}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p role="status" className="type-ui text-text-secondary">
          {summary}
        </p>
        {account && (
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => void syncNow()} loading={busy === "sync"} disabled={busy !== null && busy !== "sync"}>
              Sync now
            </Button>
            <Button variant="secondary" onClick={() => void checkNow()} loading={busy === "audit"} disabled={busy !== null && busy !== "audit"}>
              Check now
            </Button>
          </div>
        )}
      </div>
      <SaveError text={error} />
      {audit && !audit.ok && (
        <Banner
          tone="critical"
          size="compact"
          title="The check failed"
          body={`${audit.lines.join(" ")} Nothing was changed. Try again when the server is reachable. If the words say the log was rewritten, stop syncing and keep this device's copy.`}
        />
      )}

      <section aria-label="Locked, even from us" className="flex flex-col gap-2">
        <SectionHeader level={level} title="Locked, even from us" />
        <FactsCard>
          <Proof
            label="Master password"
            ok={account !== null || local}
            value={account !== null || local ? "Never leaves this computer." : "No account yet, so it is nowhere else."}
          />
          <Proof label="Secret Key" ok={kit} value={!kit ? "No recovery kit yet." : local ? "Made on this computer." : "Made here. The server has never seen it."} />
          <Proof label="Vault history" ok value="Signed by your devices." />
          {account && <Proof label="Public log" ok={!!view?.checked_at && agree} value={logValue(view)} />}
        </FactsCard>
      </section>

      {local ? (
        <section aria-label="Sync" className="flex flex-col gap-2">
          <SectionHeader level={level} title="Sync" />
          <FactsCard>
            <FieldRow size={size} label="Your vault" action={<FieldRowAction onClick={() => go("settings-server")}>Set up sync</FieldRowAction>}>
              <FieldRowValue truncate="wrap">Your vault is kept on this computer only.</FieldRowValue>
            </FieldRow>
          </FactsCard>
        </section>
      ) : (
        <section aria-label="Account and sync" className="flex flex-col gap-2">
          <SectionHeader level={level} title="Account and sync" />
          {account ? (
            <FactsCard>
              <FieldRow size={size} label="Server">
                {hostOf(account.server)}
              </FieldRow>
              <FieldRow size={size} label="Login">
                {account.login}
              </FieldRow>
              <FieldRow size={size} label="Last sync">
                {account.last_sync_at ? sentence(ageWords(account.last_sync_at)) : "Not yet"}
              </FieldRow>
              <FieldRow
                size={size}
                label="Signed in"
                action={!revoked && !account.sign_in ? <FieldRowAction onClick={() => signInNow(null)}>Sign in again</FieldRowAction> : undefined}
              >
                {account.sign_in ? "No longer" : sessionUntil(account.session_expires_at)}
              </FieldRow>
              {syncRefusal && <SaveError text={`Sync refused: ${syncRefusal}`} />}
            </FactsCard>
          ) : (
            <div className="flex flex-col gap-4 pt-1">
              <p className="type-body text-text-secondary">No account on this device. Register one on a server, yours or ours, to sync, or sign in to one you have.</p>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" size="sm" onClick={() => setDialog("register")}>
                  Register
                </Button>
                <Button variant="secondary" size="sm" onClick={() => signInNow(null)}>
                  Sign in
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      <section aria-label="This device" className="flex flex-col gap-2">
        <SectionHeader level={level} title="This device" />
        <FactsCard>
          <FieldRow size={size} label="Name">
            {status.device_name}
          </FieldRow>
          <FieldRow size={size} label="Your devices" action={<FieldRowAction onClick={() => go("settings-devices")}>Devices</FieldRowAction>}>
            {status.devices_revoked ? `${count(status.devices)} in use, ${count(status.devices_revoked)} revoked` : count(status.devices)}
          </FieldRow>
          <FieldRow size={size} label="Items">
            {count(status.live_items)}
          </FieldRow>
        </FactsCard>
      </section>

      <div className="rounded-xl rule-box">
        <ItemFold title="Details" summary={local ? "Ids and folders, for anyone helping you" : "Ids, folders, and hashes, for anyone helping you"} open={details} onOpenChange={setDetails}>
          <Details status={status} local={local} audit={audit?.ok ? audit.lines : null} level={level} />
        </ItemFold>
      </div>

      <AccountDialog
        kind={dialog}
        reason={dialog === "login" ? signIn : null}
        hasKit={kit}
        onClose={() => {
          setDialog(null)
          setSignIn(null)
        }}
        onDone={(lines, page) => {
          setDialog(null)
          setSignIn(null)
          if (page && page.page.length) showOnce(page)
          void run("account", async () => lines)
        }}
      />
      <OncePage page={once} onClose={() => setOnce(null)} />
    </div>
  )
}

const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

/** One proof: what it is, its fact in a sentence, and a green tick with Verified, or Not yet. */
function Proof({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  const size = useFactSize()
  return (
    <FieldRow
      size={size}
      label={label}
      action={
        <span className="inline-flex items-center gap-2 type-ui text-text-secondary">
          <StatusOrb state={ok ? "done" : "queued"} size="xs" tooltip={false} aria-hidden="true" />
          {ok ? "Verified" : "Not yet"}
        </span>
      }
    >
      <FieldRowValue truncate="wrap">{value}</FieldRowValue>
    </FieldRow>
  )
}

/**
 * What support asks for (brief T4, R14), shut until opened. The persona, the
 * ids, folders and hashes; the log and the mirrors' words (not for a local
 * account: no server words); the last Check now's lines; then the records
 * held back until they verify, in the check's own words (D574).
 */
function Details({ status, local, audit, level }: { status: Status; local: boolean; audit: string[] | null; level: 2 | 3 }) {
  const account = local ? null : status.account
  const view = account?.transparency ?? null
  const held = status.held_back ?? []
  return (
      <div className="flex flex-col gap-6 pt-1 pb-2">
        <MetaList>
          <MetaItem label="Persona">{status.persona_label}</MetaItem>
          <MetaItem label="Identity folder">
            <span className="break-all">{status.root}</span>
          </MetaItem>
          <MetaItem label="Data folder">
            <span className="break-all">{status.data}</span>
          </MetaItem>
          <MetaItem label="Profile">
            <span className="break-all">{`${status.profile_id} · managed by ${status.manager ?? "no app"}`}</span>
          </MetaItem>
          <MetaItem label="Device id">
            <span className="break-all">{status.device_id}</span>
          </MetaItem>
          <MetaItem label="Vault id">
            <span className="break-all">{status.vault_id}</span>
          </MetaItem>
          <MetaItem label="Vault head">
            <span className="break-all">{`${status.head_seq} · ${status.head_hash}`}</span>
          </MetaItem>
          <MetaItem label="Identity records">{`Manifest ${status.identity_seq}`}</MetaItem>
          {account && <MetaItem label="Synced">{`Seq ${account.synced_seq} · revision ${account.synced_rev}`}</MetaItem>}
          {account && (
            <MetaItem label="Public log">
              <span className="break-all">{view ? `${view.log_size.toLocaleString("en-US")} entries · root ${view.root_prefix} · ${view.audited.toLocaleString("en-US")} of yours verified` : "Not checked yet"}</span>
            </MetaItem>
          )}
        </MetaList>
        {account && (view?.mirrors ?? []).length > 0 && (
          <ul role="list" aria-label="Log mirrors" className="flex flex-col gap-2">
            {(view?.mirrors ?? []).map((c) => (
              <li key={c.url} className="type-caption text-text-secondary break-words">
                {`${c.url}: ${mirrorLine(c)}`}
              </li>
            ))}
          </ul>
        )}
        {audit && (
          <ul role="list" aria-label="Last check" className="flex flex-col gap-2">
            {audit.map((l) => (
              <li key={l} className="type-caption text-text-secondary break-words">
                {l}
              </li>
            ))}
          </ul>
        )}
        {held.length > 0 && (
          // For support: which record was held back and which check it failed. The person sees one calm line on the vault (docs/plan/49-shared-vault-quiet.md).
          <div className="flex flex-col">
            <SectionHeader level={level === 2 ? 3 : 4} title="Held back until they verify" count={held.length} />
            <ul role="list" aria-label="Held back until they verify" className="flex flex-col gap-2 pt-3">
              {held.map((l) => (
                <li key={l} className="type-caption text-text-secondary break-words">
                  {l}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
  )
}
