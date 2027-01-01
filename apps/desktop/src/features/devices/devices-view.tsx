import { useCallback, useEffect, useRef, useState } from "react"

import { Badge, Banner, Button, ConfirmDialog, Icon, MetaItem, MetaList, Spinner, cn, useAppFrame } from "@unicron/ui"

import { useGate } from "@/app/gate"
import { useHasPageBar } from "@/app/page-head"
import { usePlaces } from "@/app/places"
import { describeError, useClient } from "@/core/client"
import type { DeviceInfo, Finding, Status } from "@/core/types"
import { ItemFold } from "@/features/vault/item-card"
import { fullDate } from "@/lib/format"
import { ClockTime } from "@/components/clock-time"
import { isCancelled } from "@/features/approvals/requests"
import { AddDevice } from "@/features/depth/add-device"
import { SecurityKeysSection } from "@/features/depth/security-keys"
import { SessionsSection, sessionDevice, useSessionList } from "@/features/sessions/sessions-section"
import type { SessionView } from "@/features/sessions/live-client"

import { deviceIcon, lastUse, newDevices, platformName } from "./devices-model"

interface DevicesViewProps {
  status: Status
  onChanged: () => void
  onNotice: (text: string) => void
  /** A device to bring into view (a link from the Health screen's post-quantum line). */
  focus?: string
}

/** This device first, then the live ones as the core lists them, the revoked ones last. */
function ordered(devices: DeviceInfo[]): DeviceInfo[] {
  const rank = (d: DeviceInfo) => (d.this_device ? 0 : d.revoked_at ? 2 : 1)
  return [...devices].sort((a, b) => rank(a) - rank(b))
}

/**
 * A device's line: "macOS · Now" for this one; "iOS · Today 09:02" from its
 * session, with how long ago as the tip; "Linux · Added Nov 21" when it has
 * none; "iPadOS · Revoked Oct 2".
 */
function DeviceLine({ device: d, sessions, isNew }: { device: DeviceInfo; sessions: SessionView[] | null | undefined; isNew: boolean }) {
  const last = d.this_device || d.revoked_at || isNew ? null : lastUse(d, sessions)
  return (
    <span className="type-caption text-text-secondary">
      {`${platformName(d.platform)} · `}
      {d.this_device ? "Now" : d.revoked_at ? `Revoked ${fullDate(d.revoked_at)}` : last ? <ClockTime secs={last} /> : `Added ${fullDate(d.enrolled_at)}`}
      {isNew && " · Is this you?"}
    </span>
  )
}

/**
 * Settings, Devices (the approved Devices board, D1063; brief T2): one
 * sentence with Add a device beside it, then every device of the identity
 * in one card, this one first and the revoked ones last. A device the
 * account saw for the first time is tinted, marked New and asks "Is this
 * you?": It's mine dismisses the account's alert (the one Health lists), and
 * Revoke is beside it. Revoke asks first (brief X5); the core then runs its
 * own `Approve` gate (D101), which the app does not add to. Under it the
 * security keys, then Signed in and the ids, both folded (R14).
 */
export function DevicesView({ status, onChanged, onNotice, focus }: DevicesViewProps) {
  const client = useClient()
  const gate = useGate()
  const { go, surface } = usePlaces()
  const { phone } = useAppFrame()
  const inSidebar = useHasPageBar()
  const sessions = useSessionList()
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<DeviceInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState<ReadonlyMap<string, Finding>>(new Map())
  const [details, setDetails] = useState(false)

  const focused = useRef<HTMLLIElement | null>(null)
  const load = useCallback(
    () =>
      client
        .deviceList()
        .then(setDevices)
        .catch((e) => setError(describeError(e))),
    [client],
  )
  useEffect(() => {
    void load()
  }, [load])

  // Which devices the account saw for the first time: its alerts, from the last report. Without them the list still stands.
  useEffect(() => {
    client
      .securityReport()
      .then((r) => setFresh(newDevices(r.findings)))
      .catch(() => {})
  }, [client])

  const mine = async (f: Finding) => {
    if (f.alert === null) return
    setBusy(true)
    setError(null)
    try {
      setFresh(newDevices((await client.securityDismissAlert(f.alert)).findings))
      onChanged()
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  // The device a link named: scrolled to and focused once the list is in.
  useEffect(() => {
    const row = focused.current
    if (!row) return
    row.scrollIntoView?.({ block: "center" })
    row.focus()
  }, [devices, focus])

  const revoke = async (d: DeviceInfo) => {
    setBusy(true)
    setError(null)
    try {
      const lines = await gate.run((g) => client.deviceRevoke(d.id, g))
      onNotice(lines.join(" "))
      await load()
      onChanged()
    } catch (e) {
      if (!isCancelled(e)) setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  const server = !!status.account && !status.account.local
  const local = !!status.account?.local
  const live = devices?.filter((d) => !d.revoked_at) ?? []
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* On a phone and beside the rail the section's own head says it. */}
        {inSidebar && <p className="type-ui text-text-secondary">Every device that can open your vault.</p>}
        {server && (
          <div className="flex flex-col items-end gap-2">
            <AddDevice onNotice={onNotice} onChanged={() => void load().then(onChanged)} />
          </div>
        )}
      </div>
      {error && <Banner size="compact" title={error} />}
      {!devices && !error && <Spinner />}
      {devices && (
        <ul role="list" aria-label="Devices" className="overflow-hidden rounded-xl bg-surface-raised rule-box *:not-first:rule-t">
          {ordered(devices).map((d) => {
            const alert = d.this_device || d.revoked_at ? undefined : fresh.get(d.id)
            const named = d.id === focus
            return (
              <li
                key={d.id}
                ref={named ? focused : undefined}
                tabIndex={named ? -1 : undefined}
                // The device a link named.
                aria-current={named ? "true" : undefined}
                className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 outline-none", alert ? "bg-info-fill/10" : named && "bg-surface-hover edge-l")}
              >
                <span aria-hidden="true" className="inline-flex shrink-0 text-text-secondary">
                  <Icon name={deviceIcon(d.platform)} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className={cn("type-body break-words", d.revoked_at ? "text-text-secondary" : "text-text-body")}>{d.name}</span>
                    {alert && (
                      <span className="inline-flex items-center gap-1.5 type-caption text-text-secondary">
                        <span aria-hidden="true" className="size-1.5 rounded-full bg-info-fill" />
                        New
                      </span>
                    )}
                  </span>
                  <DeviceLine device={d} sessions={sessions?.sessions} isNew={!!alert} />
                </div>
                {d.this_device && <Badge>This device</Badge>}
                {!d.this_device && !d.revoked_at && (
                  <div className={cn("flex items-center gap-1", alert && phone ? "basis-full pl-8" : "ml-auto")}>
                    <Button size="sm" variant="ghost" onClick={() => setRevoking(d)} disabled={busy}>
                      Revoke
                    </Button>
                    {/* The web vault can't dismiss an account alert. */}
                    {alert && surface === "desktop" && (
                      <Button size="sm" variant="secondary" onClick={() => void mine(alert)} disabled={busy}>
                        It's mine
                      </Button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {devices && live.length <= 1 && !local && (
        <p className="type-ui text-text-secondary">Only this device. A second device is what gets you back in when this one is lost.</p>
      )}
      {local && (
        <div className="flex flex-col items-start gap-3">
          <p className="type-ui text-text-secondary">To use Lockdown on another device, both need a server they can reach.</p>
          <Button variant="secondary" onClick={() => go("settings-server")}>
            Set up server
          </Button>
        </div>
      )}
      {server && <SecurityKeysSection onNotice={onNotice} />}
      {devices && devices.length > 0 && (
        <div className="rounded-xl rule-box">
          {server && <SessionsSection onNotice={onNotice} list={sessions} />}
          <ItemFold title="Details" summary={server ? "Device and session ids, for anyone helping you" : "Device ids, for anyone helping you"} open={details} onOpenChange={setDetails}>
            <MetaList>
              {devices.map((d) => (
                <MetaItem key={d.id} label={d.name}>
                  <span className="break-all">{d.id}</span>
                </MetaItem>
              ))}
              {server &&
                sessions?.sessions?.map((s) => (
                  <MetaItem key={s.id} label={`Session, ${sessionDevice(s)}`}>
                    <span className="break-all">{s.id}</span>
                  </MetaItem>
                ))}
            </MetaList>
          </ItemFold>
        </div>
      )}
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        overline={revoking ? `${revoking.name} · ${platformName(revoking.platform)}` : "Device"}
        title={`Revoke ${revoking?.name ?? "this device"}?`}
        description="It can't open the vault or sync from now on. What it signed before still verifies. A revocation never comes back."
        confirmLabel="Revoke"
        tone="destructive"
        onConfirm={() => {
          const d = revoking
          setRevoking(null)
          if (d) void revoke(d)
        }}
      />
    </div>
  )
}
