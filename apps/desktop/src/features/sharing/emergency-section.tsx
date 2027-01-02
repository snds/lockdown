import { useEffect, useMemo, useState, type ReactNode } from "react"

import { AdaptiveDialog, Button, Checkbox, ConfirmDialog, Icon, NativeSelect, NativeSelectOption, useAppFrame } from "@unicron/ui"

import { useGate } from "@/app/gate"
import { useNeedsYouSource, type NeedsYouEntry } from "@/app/needs-you"
import { usePlaces, vaultPlace } from "@/app/places"
import { Card, CardGroup, CardLink, CardRow } from "@/components/card-rows"
import { PersonMark } from "@/components/person-mark"
import { describeError } from "@/core/client"
import type { ItemSummary, VaultView } from "@/core/types"
import { countName, rowDate } from "@/lib/format"

import { CompareCodes } from "./compare-codes"
import { ProtectedItems } from "./emergency-protected"
import { asksForYours, contactLine, dayAndTime, daysWords, readyForYou, requestWords, shownGrants, stoppedWords, theirLine, useShownGrant, vaultNames, wantGrant } from "./emergency-model"
import { OFFLINE_REASON } from "./people-section"
import { useSharingClient, type ContactView, type EmergencyAction, type EmergencyView } from "./sharing-client"
import { SharingPanes } from "./sharing-panes"

const WAITS = [1, 2, 3, 7, 14, 30]

interface EmergencyTabProps {
  grants: EmergencyView[]
  contacts: ContactView[]
  vaults: VaultView[]
  /** The rows, for the protected items that stay out. */
  rows: ItemSummary[]
  /** The server can be used now (online, and no split view pausing emergency steps). */
  online: boolean
  /** Not online at all: the disabled controls say so. A split view's pause is the page's Banner's to explain. */
  offline?: boolean
  /** The grant open, by id. */
  selected: string | null
  onSelect: (grant: string | null) => void
  onGrants: (grants: EmergencyView[]) => void
  onChanged: () => void
  onNotice: (text: string) => void
  /** Someone to add first, when there is nobody yet. */
  onInvite: () => void
}

/**
 * Sharing → Emergency (the approved boards, D1072): who can ask for your
 * vaults, and whose you can ask for. You have the time you picked to stop
 * someone, and only after it runs out does the server hand over the keys
 * you sealed to them (docs/plan/18-sharing.md §6).
 *
 * Someone who can ask for yours opens as a page; someone whose vaults you
 * can ask for opens as a dialog. A request for yours is needs-you row 4
 * (`EmergencyRequests`): Stop it acts at once, with no gate (D196, D221).
 */
export function EmergencyTab({ grants, contacts, vaults, rows, online, offline = !online, selected, onSelect, onGrants, onChanged, onNotice, onInvite }: EmergencyTabProps) {
  const sharing = useSharingClient()
  const phone = useAppFrame().phone
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<{ grant: string; words: string } | null>(null)
  const open = grants.find((g) => g.grant_id === selected) ?? null
  const mine = shownGrants(grants, true)
  const theirs = shownGrants(grants, false)

  const answer = async (g: EmergencyView, action: "accept" | "decline") => {
    setFailed(null)
    setBusy(g.grant_id)
    try {
      onGrants(await sharing.emergencyStep(g.grant_id, action))
      onNotice(action === "accept" ? `You're ${g.other}'s emergency contact` : `Declined ${g.other}`)
    } catch (e) {
      setFailed({ grant: g.grant_id, words: describeError(e) })
    } finally {
      setBusy(null)
    }
  }
  const invite = (g: EmergencyView) => {
    const buttons = (
      <>
        <Button type="button" variant="ghost" size="sm" disabled={!online || busy !== null} aria-label={`Decline ${g.other}`} onClick={() => void answer(g, "decline")}>
          Decline
        </Button>
        <Button type="button" size="sm" disabled={!online} loading={busy === g.grant_id} aria-label={`Accept ${g.other}`} onClick={() => void answer(g, "accept")}>
          Accept
        </Button>
      </>
    )
    return (
      <CardRow
        key={g.grant_id}
        lead={<PersonMark name={g.other} />}
        title={`${g.other} wants you as their emergency contact`}
        detail={
          <div className="flex flex-col gap-2">
            {theirLine(g)}
            {failed?.grant === g.grant_id && <Refused words={failed.words} />}
            {phone && <div className="flex gap-2">{buttons}</div>}
          </div>
        }
        end={phone ? undefined : buttons}
      />
    )
  }
  const list = (
    <>
      <CardGroup title="Can ask for your vaults">
        {mine.map((g) => (
          <CardLink key={g.grant_id} lead={<PersonMark name={g.other} />} title={g.other} detail={contactLine(g)} onClick={() => onSelect(g.grant_id)} />
        ))}
        <CardLink title="Add someone" detail={offline ? OFFLINE_REASON : undefined} end="add" disabled={!online} onClick={() => setAdding(true)} />
      </CardGroup>
      {theirs.length > 0 && (
        <CardGroup title="You can ask for theirs">
          {theirs.map((g) => (g.state === "invited" ? invite(g) : <CardLink key={g.grant_id} lead={<PersonMark name={g.other} />} title={g.other} detail={theirLine(g)} onClick={() => onSelect(g.grant_id)} />))}
        </CardGroup>
      )}
    </>
  )
  return (
    <>
      <SharingPanes
        name="Emergency"
        backLabel="Emergency"
        onBack={() => onSelect(null)}
        list={list}
        detail={open?.mine ? <ContactDetail key={open.grant_id} grant={open} online={online} onGrants={onGrants} onNotice={onNotice} onRemoved={() => onSelect(null)} /> : null}
      />
      {open && !open.mine && open.state !== "invited" && (
        <TheirVaults key={open.grant_id} grant={open} vaults={vaults} online={online} onClose={() => onSelect(null)} onGrants={onGrants} onChanged={onChanged} onNotice={onNotice} />
      )}
      {adding && (
        <AddEmergency
          contacts={contacts}
          vaults={vaults}
          rows={rows}
          onInvite={() => {
            setAdding(false)
            onInvite()
          }}
          onClose={() => setAdding(false)}
          onCompared={onChanged}
          onNotice={onNotice}
          onAdded={(list, login) => {
            setAdding(false)
            onGrants(list)
            onNotice(`Asked ${login} to be your emergency contact`)
          }}
        />
      )}
    </>
  )
}

/** Why something was refused, where it was pressed. */
function Refused({ words }: { words: string }) {
  return (
    <p role="alert" className="type-caption text-critical-text">
      {words}
    </p>
  )
}

/** Someone who can ask for your vaults: what they could open, how long you have to stop it, and what happened. */
function ContactDetail({ grant, online, onGrants, onNotice, onRemoved }: { grant: EmergencyView; online: boolean; onGrants: (grants: EmergencyView[]) => void; onNotice: (text: string) => void; onRemoved: () => void }) {
  const sharing = useSharingClient()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const over = grant.state === "declined" || grant.state === "revoked"
  const history = [...grant.history].sort((a, b) => b.at - a.at)
  const remove = async () => {
    setError(null)
    try {
      onGrants(await sharing.emergencyStep(grant.grant_id, "revoke"))
    } catch (e) {
      setError(describeError(e))
      throw e
    }
    setAsking(false)
    onNotice(`${grant.other} is no longer your emergency contact`)
    onRemoved()
  }
  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center gap-3">
        <PersonMark name={grant.other} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="type-ui break-words text-text-body">{grant.other}</h2>
          <p className="type-caption text-text-secondary">{grant.state === "accepted" || asksForYours(grant) ? "Your emergency contact" : contactLine(grant)}</p>
        </div>
        {!over && (
          <Button type="button" variant="ghost-destructive" size="sm" disabled={!online} onClick={() => setAsking(true)}>
            Remove
          </Button>
        )}
      </header>
      <Card label="Emergency access">
        <CardRow title="Could open" end={<span className="text-text-secondary">{vaultNames(grant.vaults)}</span>} />
        <CardRow title="Time to stop it" end={<span className="text-text-secondary">{daysWords(grant.wait_days)}</span>} />
      </Card>
      {history.length > 0 && (
        <CardGroup title="What happened" level={3}>
          {history.map((h, i) => (
            <CardRow key={i} title={h.words} detail={<time dateTime={new Date(h.at * 1000).toISOString()}>{rowDate(h.at)}</time>} />
          ))}
        </CardGroup>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={(o) => !o && setAsking(false)}
        title={`Remove ${grant.other}?`}
        description={grant.state === "released" ? "They already opened your vaults. Removing them stops new access, and you should change what matters." : "They can no longer ask for your vaults."}
        confirmLabel="Remove"
        tone="destructive"
        error={error ?? undefined}
        onConfirm={remove}
      />
    </div>
  )
}

/** Someone whose vaults you can ask for: ask, wait, then open. */
function TheirVaults({ grant, vaults, online, onClose, onGrants, onChanged, onNotice }: {
  grant: EmergencyView
  vaults: VaultView[]
  online: boolean
  onClose: () => void
  onGrants: (grants: EmergencyView[]) => void
  onChanged: () => void
  onNotice: (text: string) => void
}) {
  const sharing = useSharingClient()
  const { go } = usePlaces()
  const [busy, setBusy] = useState<EmergencyAction | "open" | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const who = grant.other
  const wait = daysWords(grant.wait_days)
  const opened = vaults.filter((v) => v.sharing?.kind === "emergency" && v.sharing.owner === who)

  const step = async (action: EmergencyAction | "open") => {
    setError(null)
    setBusy(action)
    try {
      onGrants(action === "open" ? await sharing.emergencyOpen(grant.grant_id) : await sharing.emergencyStep(grant.grant_id, action))
      if (action === "open") onChanged()
      if (action === "withdraw") onNotice(`Taken back. ${who} stays as they were`)
      return true
    } catch (e) {
      setError(describeError(e))
      return false
    } finally {
      setBusy(null)
    }
  }
  const leave = (
    <div className="me-auto">
      <Button type="button" variant="ghost-destructive" disabled={!online || busy !== null} onClick={() => setLeaving(true)}>
        Stop being their contact
      </Button>
    </div>
  )
  const done = (variant: "default" | "ghost") => (
    <Button type="button" variant={variant} onClick={onClose}>
      Done
    </Button>
  )

  const view = {
    accepted: {
      title: `${who}'s vaults`,
      body: <p className="type-body text-text-secondary">{`If ${who} can't get to their vaults, you can ask. They're told right away and have ${wait} to stop it.`}</p>,
      footer: (
        <>
          {leave}
          <Button type="button" disabled={!online} loading={busy === "request"} onClick={() => void step("request")}>
            Ask for access
          </Button>
        </>
      ),
    },
    requested: {
      title: `${who}'s vaults`,
      body: (
        <Card>
          <CardRow icon="time" title={grant.release_at ? `Opens ${dayAndTime(grant.release_at)}` : `Opens after ${wait}`} detail={`${who} has been told and can stop it. Lockdown tells you when it opens.`} />
        </Card>
      ),
      footer: (
        <>
          <Button type="button" variant="ghost" disabled={!online} loading={busy === "withdraw"} onClick={() => void step("withdraw")}>
            Take it back
          </Button>
          {done("default")}
        </>
      ),
    },
    ready: {
      title: `${who}'s vaults`,
      body: <p className="type-body text-text-secondary">{`The ${wait} ran out, so you can open them. You can read and copy, but not change anything.`}</p>,
      footer: (
        <>
          {leave}
          <Button type="button" disabled={!online} loading={busy === "open"} onClick={() => void step("open")}>
            Open their vaults
          </Button>
        </>
      ),
    },
    released: {
      title: `${who}'s vaults are open`,
      body: (
        <>
          {opened.length > 0 && (
            <Card label="Their vaults">
              {opened.map((v, i) => (
                <CardRow
                  key={v.id}
                  icon="folder"
                  title={v.name}
                  detail={countName(v.items, "item")}
                  end={
                    <Button type="button" variant={i === 0 ? "default" : "secondary"} size="sm" aria-label={`Open ${v.name}`} onClick={() => go(vaultPlace(v.id))}>
                      Open
                    </Button>
                  }
                />
              ))}
            </Card>
          )}
          <p className="type-body text-text-secondary">They're in your sidebar too. You can read and copy, but not change anything.</p>
        </>
      ),
      footer: done("ghost"),
    },
  }[grant.state as "accepted" | "requested" | "ready" | "released"] as { title: string; body: ReactNode; footer: ReactNode } | undefined

  if (!view) return null
  return (
    <>
      <AdaptiveDialog open={!leaving} onOpenChange={(o) => !o && onClose()} size="form" title={view.title} footer={view.footer}>
        <div className="flex flex-col gap-4">
          {view.body}
          {error && <Refused words={error} />}
        </div>
      </AdaptiveDialog>
      <ConfirmDialog
        open={leaving}
        onOpenChange={(o) => !o && setLeaving(false)}
        title={`Stop being ${who}'s contact?`}
        description="You can no longer ask for their vaults. They can add you again."
        confirmLabel="Stop"
        tone="destructive"
        error={error ?? undefined}
        onConfirm={async () => {
          if (!(await step("decline"))) throw new Error("refused")
          onNotice(`You're no longer ${who}'s emergency contact`)
          onClose()
        }}
      />
    </>
  )
}

interface EmergencyRequestsProps {
  grants: EmergencyView[]
  online: boolean
  /** On Sharing itself, Stop it is there at once. From another screen, Review comes here first. */
  here?: boolean
  onGrants: (grants: EmergencyView[]) => void
  /** Opens the grant (Sharing → Emergency). */
  onReview: (grant: string) => void
  onNotice: (text: string) => void
  onError?: (words: string) => void
}

/**
 * Needs-you row 4: someone asked for your vaults, or vaults you asked for
 * can be opened. Stop it stops a request at once: taking access away never
 * asks for the gate (D196, D221). Offline, or while a split view pauses
 * emergency steps, Stop it would fail, so Review stands in for it.
 */
export function EmergencyRequests({ grants, ...rest }: EmergencyRequestsProps) {
  const shown = useShownGrant()
  const [later, setLater] = useState<string[]>([])
  return (
    <>
      {grants.filter(asksForYours).map((g) => (
        <EmergencyRequest key={g.grant_id} grant={g} {...rest} />
      ))}
      {grants
        .filter((g) => readyForYou(g) && g.grant_id !== shown && !later.includes(g.grant_id))
        .map((g) => (
          <EmergencyReady key={g.grant_id} grant={g} onReview={rest.onReview} onLater={() => setLater((l) => [...l, g.grant_id])} />
        ))}
    </>
  )
}

function EmergencyRequest({ grant, online, here = false, onGrants, onReview, onNotice, onError }: Omit<EmergencyRequestsProps, "grants"> & { grant: EmergencyView }) {
  const sharing = useSharingClient()
  const [busy, setBusy] = useState(false)
  const entry = useMemo<NeedsYouEntry>(() => {
    const stop = async () => {
      setBusy(true)
      try {
        onGrants(await sharing.emergencyStep(grant.grant_id, "stop"))
        onNotice(stoppedWords(grant))
      } catch (e) {
        onError?.(describeError(e))
      } finally {
        setBusy(false)
      }
    }
    return {
      id: `emergency:${grant.grant_id}`,
      priority: 4,
      ...requestWords(grant),
      action: here && online ? { label: "Stop it", onClick: () => void stop(), busy } : { label: "Review", onClick: () => onReview(grant.grant_id) },
      shows: "every",
    }
  }, [grant, here, online, busy, sharing, onGrants, onNotice, onError, onReview])
  useNeedsYouSource(entry)
  return null
}

/** The time ran out on vaults you asked for: Lockdown said it would tell you. */
function EmergencyReady({ grant, onReview, onLater }: { grant: EmergencyView; onReview: (grant: string) => void; onLater: () => void }) {
  const entry = useMemo<NeedsYouEntry>(
    () => ({
      id: `emergency-ready:${grant.grant_id}`,
      priority: 4,
      title: "Emergency access",
      line: `You can open ${grant.other}'s vaults`,
      hint: `The ${daysWords(grant.wait_days)} ran out and they didn't stop it.`,
      action: { label: "Review", onClick: () => onReview(grant.grant_id) },
      textAction: { label: "Not now", onClick: onLater },
      shows: "every",
    }),
    [grant, onReview, onLater],
  )
  useNeedsYouSource(entry)
  return null
}

/**
 * Row 4 for every screen: reads the grants at mount and every minute, and
 * registers what waits. Review goes to Sharing → Emergency and opens the
 * grant. The shell mounts it once, everywhere but on Sharing, which draws
 * `EmergencyRequests` from its own overview.
 */
export function EmergencyWatch({ enabled = true, onNotice }: { enabled?: boolean; onNotice: (text: string) => void }) {
  const sharing = useSharingClient()
  const { go } = usePlaces()
  const [grants, setGrants] = useState<EmergencyView[]>([])
  const [online, setOnline] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    const read = () =>
      sharing
        .overview()
        .then((o) => {
          if (!live) return
          setGrants(o.emergency)
          setOnline(o.online && !o.paused)
        })
        .catch(() => {})
    void read()
    const timer = window.setInterval(() => void read(), 60_000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [enabled, sharing])
  if (!enabled) return null
  return (
    <EmergencyRequests
      grants={grants}
      online={online}
      onGrants={setGrants}
      onNotice={onNotice}
      onReview={(id) => {
        wantGrant(id)
        go("sharing-emergency")
      }}
    />
  )
}

/**
 * "Add an emergency contact": who, how long you have to stop them, and what
 * they could open. Someone whose codes you never compared is compared first,
 * because they could open your vaults; here alone that isn't optional. The
 * yes goes through the gate.
 */
function AddEmergency({ contacts, vaults, rows, onInvite, onClose, onCompared, onNotice, onAdded }: {
  contacts: ContactView[]
  vaults: VaultView[]
  rows: ItemSummary[]
  onInvite: () => void
  onClose: () => void
  /** Codes were compared on the way, so the person is verified now. */
  onCompared: () => void
  onNotice: (text: string) => void
  onAdded: (list: EmergencyView[], login: string) => void
}) {
  const sharing = useSharingClient()
  const gate = useGate()
  const own = vaults.filter((v) => !v.sharing || v.sharing.owned)
  const [who, setWho] = useState(contacts[0]?.account_id ?? "")
  const [wait, setWait] = useState("7")
  const [picked, setPicked] = useState<string[]>(() => own.filter((v) => v.primary).map((v) => v.id))
  const [comparing, setComparing] = useState(false)
  const [none, setNone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const contact = contacts.find((c) => c.account_id === who)

  if (!contact)
    return (
      <AdaptiveDialog
        open
        onOpenChange={(o) => !o && onClose()}
        size="form"
        title="Add an emergency contact"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" onClick={onInvite}>
              Invite someone
            </Button>
          </>
        }
      >
        <p className="type-body text-text-secondary">Invite someone to Sharing first, then add them here.</p>
      </AdaptiveDialog>
    )

  const add = async () => {
    setError(null)
    setBusy(true)
    try {
      onAdded(await gate.run((g) => sharing.addEmergency(contact.login, Number(wait), picked, g)), contact.login)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }
  const ask = () => {
    setError(null)
    if (picked.length === 0) return setNone(true)
    if (contact.verified) void add()
    else setComparing(true)
  }
  return (
    <>
      <AdaptiveDialog
        open={!comparing}
        onOpenChange={(o) => !o && !busy && onClose()}
        size="form"
        closeOnOutsideClick={false}
        title="Add an emergency contact"
        footer={
          <>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" loading={busy} onClick={ask}>
              Ask them
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <Card>
            <CardRow
              titleId="emergency-who"
              title="Who"
              end={
                <NativeSelect aria-labelledby="emergency-who" value={who} disabled={busy} onChange={(e) => setWho(e.target.value)}>
                  {contacts.map((c) => (
                    <NativeSelectOption key={c.account_id} value={c.account_id}>
                      {c.login}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              }
            />
            <CardRow
              titleId="emergency-wait"
              title="Time to stop it"
              detail="You're told the moment they ask"
              end={
                <NativeSelect aria-labelledby="emergency-wait" value={wait} disabled={busy} onChange={(e) => setWait(e.target.value)}>
                  {WAITS.map((d) => (
                    <NativeSelectOption key={d} value={String(d)}>
                      {daysWords(d)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              }
            />
          </Card>
          <div className="flex flex-col gap-2">
            <CardGroup title="What they could open" level={3}>
              {own.map((v) => (
                <label key={v.id} className="flex min-h-12 items-center gap-3 px-4 py-2 type-ui text-text-body hover:bg-state-hover">
                  <Checkbox
                    aria-label={v.name}
                    checked={picked.includes(v.id)}
                    disabled={busy}
                    onCheckedChange={(on) => {
                      setNone(false)
                      setPicked((p) => (on === true ? [...p, v.id] : p.filter((x) => x !== v.id)))
                    }}
                  />
                  <span className="min-w-0 flex-1">{v.name}</span>
                  <span className="text-text-secondary">{countName(v.items, "item")}</span>
                </label>
              ))}
              <ProtectedItems items={rows.filter((r) => r.crown_jewel && r.vault_id !== undefined && picked.includes(r.vault_id))} />
            </CardGroup>
            {none && (
              <p role="alert" className="flex items-center gap-1 type-caption text-critical-text">
                <Icon name="warning" size={16} aria-hidden="true" />
                Pick at least one vault.
              </p>
            )}
          </div>
          {error && <Refused words={error} />}
        </div>
      </AdaptiveDialog>
      <CompareCodes
        who={comparing ? contact : null}
        required
        description={`${contact.login} could open your vaults, so make sure it's really their device. Check these numbers match, in person or on a call.`}
        onClose={() => setComparing(false)}
        onMatch={async (code) => {
          await sharing.verify(contact.account_id, code)
          onCompared()
          setComparing(false)
          await add()
        }}
        onDiffer={() => onNotice(`Not added. Ask ${contact.login} about their device first`)}
      />
    </>
  )
}
