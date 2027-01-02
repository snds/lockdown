import { useEffect, useState, type ReactNode } from "react"

import { Button, StatusOrb, useAppFrame } from "@unicron/ui"

import { usePlaces } from "@/app/places"
import { Card, CardGroup, CardLink, CardRow } from "@/components/card-rows"
import { PersonMark } from "@/components/person-mark"
import { describeError, useClient } from "@/core/client"
import { decodeAndWipe } from "@/core/secret-bytes"
import type { BackupStatus, OncePage as OncePageData, Status } from "@/core/types"
import { KIT_WORKS, KitDialog } from "@/features/account/kit-dialog"
import { leftOutOfBackups } from "@/features/backups/backups-model"
import { useEmergencySheet } from "@/features/bridges/emergency-sheet"
import { PasswordReminderSetting, useRecoveryFacts, type RecoveryFacts } from "@/features/depth/reminders"
import { daysWords, wantGrant } from "@/features/sharing/emergency-model"
import { useSharingClient, type EmergencyView } from "@/features/sharing/sharing-client"
import { OncePage, type ShownPage } from "@/features/status/once-page"
import { countName, fullDate } from "@/lib/format"

interface RecoveryViewProps {
  status: Status
  onChanged: () => void
  onNotice: (text: string) => void
}

/** A grant that still stands: its person can ask, has asked, or hasn't answered yet. */
const standing = (g: EmergencyView) => g.mine && g.state !== "declined" && g.state !== "revoked"

function personLine(g: EmergencyView): string {
  if (g.state === "invited") return "Hasn't answered yet"
  if (g.state === "requested") return `Asked to open your vaults${g.release_at ? `. They open ${fullDate(g.release_at)}` : ""}`
  if (g.state === "ready" || g.state === "released") return "Can open your vaults now"
  return `Can ask for ${countName(g.vaults.length, "vault")}. You get ${daysWords(g.wait_days)} to stop it`
}

/** A row with one thing to do: a button at its end, or the whole row on a phone. */
function DoRow({ title, detail, action, busy, onDo }: { title: string; detail: ReactNode; action: string; busy?: boolean; onDo: () => void }) {
  const phone = useAppFrame().phone
  if (phone) return <CardLink title={title} detail={detail} onClick={onDo} />
  return (
    <CardRow
      title={title}
      detail={detail}
      end={
        <Button variant="ghost" size="sm" loading={busy} aria-label={`${action}: ${title}`} onClick={onDo}>
          {action}
        </Button>
      }
    />
  )
}

/**
 * Settings → Recovery (the approved Recovery board, D1071): how you get
 * back in if you lose every device. The kit and whether it was checked,
 * someone you trust, how often to ask for the master password, and, only
 * when there is something, what is worth fixing.
 *
 * Not in the web vault (W1): its Settings has no Recovery section.
 */
export function RecoveryView({ status, onChanged, onNotice }: RecoveryViewProps) {
  const client = useClient()
  const { go } = usePlaces()
  const facts = useRecoveryFacts()
  const sheet = useEmergencySheet()
  const people = usePeople(status.account !== null)
  const backups = useBackups()
  const [dialog, setDialog] = useState<"kit-create" | "kit-verify" | null>(null)
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [once, setOnce] = useState<ShownPage | null>(null)
  const kit = status.recovery
  const hasAccount = status.account !== null
  const drill = facts.reminders?.drill

  const made = (page: OncePageData) => {
    setOnce({ title: "Your recovery kit", lines: page.lines, text: page.page.length ? decodeAndWipe(page.page) : null })
    facts.reload()
    onChanged()
  }
  /** The first kit of a vault with no account needs no password and replaces nothing: it is made at once. */
  const makeFirst = async () => {
    if (hasAccount) return setDialog("kit-create")
    setMaking(true)
    setError(null)
    try {
      made(await client.kitCreate({ replace: false }))
    } catch (e) {
      setError(describeError(e))
    } finally {
      setMaking(false)
    }
  }
  const emergency = (grant: string | null) => {
    if (grant) wantGrant(grant)
    go("sharing-emergency")
  }
  const fixes = worthFixing(facts, backups, { backups: () => go("settings-backups"), check: () => setDialog("kit-verify"), people: () => emergency(null) })

  return (
    <div className="flex flex-col gap-6">
      <CardGroup title="Recovery kit">
        {kit === "none" ? (
          <CardRow
            title="You have no recovery kit"
            detail={error ? <Refused>{error}</Refused> : "One page that gets you back in if you lose every device"}
            needsYou
            end={
              <Button size="sm" loading={making} onClick={() => void makeFirst()}>
                Make a kit
              </Button>
            }
          />
        ) : (
          <CardRow
            title={kit === "drilled" ? "Your kit opens this vault" : "You have a recovery kit"}
            detail={<KitState kit={kit} at={drill?.last_drilled_at ?? null} due={drill?.due ?? false} />}
            needsYou={kit !== "drilled" || drill?.due}
            end={
              <Button variant="secondary" size="sm" onClick={() => setDialog("kit-verify")}>
                {kit === "drilled" ? "Check again" : "Check it"}
              </Button>
            }
          />
        )}
        {kit !== "none" && <DoRow title="Make a new kit" detail="The old one stops working" action="Make new" onDo={() => setDialog("kit-create")} />}
      </CardGroup>

      <CardGroup title="Someone you trust">
        {people.map((g) => (
          <CardLink key={g.grant_id} lead={<PersonMark name={g.other} />} title={g.other} detail={personLine(g)} onClick={() => emergency(g.grant_id)} />
        ))}
        {people.length === 0 && <CardLink title="Add someone" detail={hasAccount ? "They can ask for your vaults. You get time to stop it" : "Needs a Lockdown account, for you and for them"} onClick={() => emergency(null)} />}
        {sheet && <DoRow title="Emergency sheet" detail={sheet.error ? <Refused>{sheet.error}</Refused> : "Where things are and who to call. No passwords"} action="Open" busy={sheet.busy} onDo={sheet.open} />}
      </CardGroup>

      <PasswordReminderSetting facts={facts} />

      {fixes.length > 0 && (
        <section aria-labelledby="worth-fixing" className="flex flex-col gap-2">
          <h2 id="worth-fixing" className="type-ui text-text-secondary">
            Worth fixing
          </h2>
          <Card>
            {fixes.map((f) => (
              <CardRow
                key={f.title}
                title={f.title}
                detail={f.detail}
                needsYou
                end={
                  <Button variant="secondary" size="sm" onClick={f.onDo}>
                    {f.action}
                  </Button>
                }
              />
            ))}
          </Card>
        </section>
      )}

      <KitDialog
        kind={dialog}
        hasAccount={hasAccount}
        replace={kit !== "none"}
        onClose={() => setDialog(null)}
        onDone={(page) => {
          setDialog(null)
          if (page) return made(page)
          facts.reload()
          onChanged()
          onNotice(KIT_WORKS)
        }}
      />
      <OncePage page={once} onClose={() => setOnce(null)} />
      {sheet?.viewer}
    </div>
  )
}

/** A refusal in the core's words, in the place of a row's line. */
function Refused({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="text-critical-text">
      {children}
    </span>
  )
}

/** Green only for a check that passed and still counts; the dot and plain words for the rest. */
function KitState({ kit, at, due }: { kit: string; at: number | null; due: boolean }) {
  if (kit !== "drilled") return <>Check that it works before you need it</>
  if (due) return <>{at ? `Last checked ${fullDate(at)}. Time to check it again` : "Time to check it again"}</>
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusOrb state="done" size="xs" tooltip={false} aria-hidden="true" />
      {at ? `Verified ${fullDate(at)}` : "Verified"}
    </span>
  )
}

interface Fix {
  title: string
  detail?: string
  action: string
  onDo: () => void
}

/** What is worth fixing: protected items the backups leave out, and the core's own checks that didn't pass. The kit has its own row. */
function worthFixing(facts: RecoveryFacts, backups: BackupStatus | null, to: { backups: () => void; check: () => void; people: () => void }): Fix[] {
  const out: Fix[] = []
  const left = backups ? leftOutOfBackups(backups) : 0
  if (left > 0)
    out.push({ title: `${countName(left, "protected item")} ${left === 1 ? "isn't" : "aren't"} in your backups`, detail: `Include ${left === 1 ? "it" : "them"} so a backup can bring ${left === 1 ? "it" : "them"} back`, action: "Review", onDo: to.backups })
  if (facts.error) out.push({ title: "Lockdown couldn't finish its checks", detail: facts.error, action: "Try again", onDo: facts.reload })
  for (const c of facts.checks ?? []) {
    if (c.ok) continue
    if (c.what === "secret-key") out.push({ title: "This device doesn't keep your Secret Key", detail: "Check your kit with your master password, and it will", action: "Check kit", onDo: to.check })
    if (c.what === "contact") out.push({ title: c.words, action: "Review", onDo: to.people })
  }
  return out
}

/** The people who can ask for your vaults, in the order the server gives. None while they can't be read. */
function usePeople(hasAccount: boolean): EmergencyView[] {
  const sharing = useSharingClient()
  const [people, setPeople] = useState<EmergencyView[]>([])
  useEffect(() => {
    if (!hasAccount) return
    let live = true
    sharing
      .overview()
      .then((o) => live && setPeople(o.emergency.filter(standing)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [hasAccount, sharing])
  return people
}

function useBackups(): BackupStatus | null {
  const client = useClient()
  const [backups, setBackups] = useState<BackupStatus | null>(null)
  useEffect(() => {
    let live = true
    client
      .backupStatus()
      .then((b) => live && setBackups(b))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [client])
  return backups
}
