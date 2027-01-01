import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import {
  AppFramePageHead,
  Banner,
  Button,
  EmptyState,
  Icon,
  IconButton,
  ListRow,
  SectionHeader,
  Skeleton,
  useAppFrame,
} from "@unicron/ui"

import { useCrumb } from "@/app/crumbs"
import { NeedsYouSlot, useNeedsYouBlock, useNeedsYouUnderHead } from "@/app/needs-you"
import { notify } from "@/app/notify"
import { usePlaces } from "@/app/places"
import { useShell } from "@/app/shell"
import { clockWords, useStatusItem } from "@/app/status"
import { describeError, useClient } from "@/core/client"
import type { BackupStatus, Finding, ItemSummary, SecurityReport } from "@/core/types"
import { ageWords, countName, dayWithYear, fullDate, rowDate } from "@/lib/format"

import { AccountDetail, AccountsList, useFederation } from "@/features/bridges/federation"
import { IncidentDetail, IncidentsList, flowsUnderWay, useIncidents } from "@/features/bridges/incidents"
import { GuideAttribution } from "@/features/bridges/setup-guide"
import { DuplicateDetail, DuplicatesList, duplicatesWords, groupKey, useDuplicates } from "@/features/organization/duplicates-review"
import { DetailPane } from "@/features/vault/detail-pane"
import { kindWord } from "@/features/vault/detail-model"
import { ItemFold } from "@/features/vault/item-card"

import { FindingDetail } from "./finding-detail"
import { FindingRow } from "./finding-row"
import { PqStatusLine } from "./pq-status-line"
import { healthWords, inOrder, readHealth, type Later } from "./health-model"
import { HealthCard, HealthSection, LinkRow, NeedRow, ProtectionRow, WhatIsChecked } from "./health-rows"
import { attentionWord, hostOf, nextAfter, placeOf } from "./security-model"
import { usePlaybooks } from "./use-playbooks"

/** A breach check older than this runs again when the screen opens. */
const RECHECK_AFTER_SECS = 24 * 3600

/** What a kind that can wait is called over its rows. */
const LATER_NAMES: Record<Later["key"], string> = { reused: "Shared passwords", weak: "Could be stronger", missing_2fa: "No second step", other: "Also", expiring: "Expiring" }

/** A day the core writes as `2026-10-16`, in words. */
function dayOf(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number)
  return year && month && day ? dayWithYear(year, month, day) : iso
}

interface SecurityViewProps {
  /** The item rows, for the lists Health holds (Expiring, Needs attention, Duplicates). Left out, Health reads them itself (the web vault). */
  rows?: ItemSummary[]
  /** Kept for hosts that pass it: Health opens items in its own detail (brief H2). */
  onOpenItem?: (id: string) => void
  /** Goes to Settings → Devices, to one device when named. */
  onDevices: (deviceId?: string) => void
  /** Goes to Settings → Recovery (a guided flow's new kit). */
  onRecovery?: () => void
  /** A dismissal, a merge or a delete wrote a new version of an item: reload the list. */
  onChanged?: () => void
  onNotice?: (text: string) => void
  /** The web vault draws no password checks (brief H1, W1): no hero, no metrics, no Fix groups, no MORE HELP. */
  surface?: "desktop" | "web"
}

/** What Health has open beside its lists, or pushed on a phone (brief H2, H3, H4, V3). */
type Open =
  | { place: "fix"; finding: string; group?: Later["key"] }
  | { place: "later"; group: Later["key"] }
  | { place: "item"; item: string }
  | { place: "duplicates"; group?: string }
  | { place: "accounts"; provider?: string }
  | { place: "incidents"; flow?: string }

/**
 * A pushed screen inside Health's one column (a phone, medium width): the
 * frame's top bar takes its way back, and its bottom row the screen's
 * primary, as for a pushed detail. Health is a page the shell mounts in one
 * column, so it tells the frame itself (unicron gap: a pushed screen inside
 * an `AppFrameColumn`). Beside the sidebar at the expanded width nothing is
 * pushed.
 */
function usePushedInPage(pushed: boolean, onBack: () => void) {
  const { setDetailOpen, setBack } = useAppFrame()
  const latest = useRef(onBack)
  useLayoutEffect(() => {
    latest.current = onBack
  })
  useLayoutEffect(() => {
    if (!pushed) return
    setDetailOpen(true)
    setBack({ label: "Back", onBack: () => latest.current() })
    return () => {
      setDetailOpen(false)
      setBack(null)
    }
  }, [pushed, setDetailOpen, setBack])
}

/**
 * Health, as its approved board draws it (D1059): one column with what
 * needs the person, worst first, each row with its one fix; what can wait,
 * one row a kind; the protections and how each stands; then the ways to
 * look further. No score and no count of each kind: the line under the name
 * says how many things need the person, as the sidebar's badge does.
 *
 * A finding, an item, Duplicates, an account or a guided flow opens beside
 * the lists at the expanded width, and as a pushed screen narrower. The
 * report is the core's cached one; the network checks run when it is a day
 * old, or on Check now (a pull, on a phone).
 */
export function SecurityView({ rows: given, onDevices, onRecovery, onChanged, onNotice, surface = "desktop" }: SecurityViewProps) {
  const client = useClient()
  const frame = useAppFrame()
  // A list of rows on a phone is full bleed, as Items' list and Mobile / 09 draw it: the rows run edge to edge
  // and keep their own 16 inside, so their titles line up with the Section Header above (the page keeps the 16).
  const rowList = frame.phone ? "-mx-4 flex flex-col" : "flex flex-col"
  const web = surface === "web"
  const { go } = usePlaces()
  const { edit } = useShell()
  const playbooks = usePlaybooks()
  const say = useCallback((text: string) => (onNotice ? onNotice(text) : notify(text)), [onNotice])
  const changed = useCallback(() => onChanged?.(), [onChanged])

  // --- what Health reads ------------------------------------------------------------------------
  const [report, setReport] = useState<SecurityReport | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checks, setChecks] = useState(0)
  const [reads, setReads] = useState(0)
  const autoChecked = useRef(false)
  const [own, setOwn] = useState<ItemSummary[] | null>(null)
  const [backup, setBackup] = useState<BackupStatus | null>(null)
  const rows = given ?? own

  const check = useCallback(async () => {
    setChecking(true)
    try {
      setReport(await client.securityCheck())
      setCheckError(null)
      setReadError(null)
    } catch (e) {
      setCheckError(describeError(e))
    } finally {
      setChecking(false)
      setChecks((n) => n + 1)
    }
  }, [client])

  useEffect(() => {
    if (web) return
    let live = true
    client
      .securityReport()
      .then((r) => {
        if (!live) return
        setReport(r)
        setReadError(null)
        const now = Math.floor(Date.now() / 1000)
        const stale =
          (r.breach.enabled && (r.breach.unchecked > 0 || !r.breach.checked_at || now - r.breach.checked_at > RECHECK_AFTER_SECS)) ||
          (r.alerts.account && r.alerts.checked_at === null)
        if (stale && !autoChecked.current) {
          autoChecked.current = true
          void check()
        }
      })
      .catch((e) => live && setReadError(describeError(e)))
    return () => {
      live = false
    }
  }, [client, check, web, reads])

  const [rowsRound, setRowsRound] = useState(0)
  useEffect(() => {
    if (given) return
    let live = true
    client
      .list()
      .then((r) => live && setOwn(r))
      .catch(() => live && setOwn([]))
    return () => {
      live = false
    }
  }, [client, given, rowsRound])
  const reloadRows = useCallback(() => {
    changed()
    setRowsRound((n) => n + 1)
  }, [changed])

  useEffect(() => {
    let live = true
    if (!web)
      client
        .backupStatus()
        .then((b) => live && setBackup(b))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [client, web])

  // --- what is open -----------------------------------------------------------------------------
  const [open, setOpen] = useState<Open | null>(null)
  const [showDismissed, setShowDismissed] = useState(false)
  const dupes = useDuplicates(open?.place === "duplicates")
  const federation = useFederation(reloadRows, say)
  const incidents = useIncidents()
  const bridges = !web && federation.available

  const findings = report?.findings ?? []
  const dismissed = report?.dismissed ?? []
  const finding = open?.place === "fix" ? ([...findings, ...dismissed].find((f) => f.id === open.finding) ?? null) : null
  const health = useMemo(() => readHealth(report, rows ?? []), [report, rows])
  const ordered = useMemo(() => inOrder(health), [health])
  const itemTitle = open?.place === "item" ? (rows?.find((r) => r.id === open.item)?.title ?? "Item") : null
  const group = open?.place === "duplicates" && open.group ? (dupes.groups?.find((g) => groupKey(g) === open.group) ?? null) : null
  const provider = open?.place === "accounts" && open.provider ? (federation.map?.providers.find((p) => p.id === open.provider) ?? null) : null
  const flow = open?.place === "incidents" && open.flow ? (incidents.list?.find((i) => i.id === open.flow) ?? null) : null

  // The crumb follows what is open: TOOLS // HEALTH // {item}, // DUPLICATES, // ACCOUNTS, // SOMETHING HAPPENED.
  const crumb: string[] | null = !open
    ? null
    : open.place === "fix"
      ? [finding?.item_title ?? finding?.title ?? "Finding"]
      : open.place === "item"
        ? [itemTitle ?? "Item"]
        : open.place === "duplicates"
          ? ["Duplicates"]
          : open.place === "accounts"
            ? ["Accounts", ...(provider ? [provider.name] : [])]
            : ["Something happened", ...(flow ? [flow.title] : [])]
  useCrumb(crumb)

  // The status line's end: CHECKING, FIX 1 OF 3, or CHECKED 09:40.
  const where = finding && !finding.dismissed ? placeOf(ordered, finding.id) : null
  const checkedAt = report ? (report.breach.checked_at ?? report.generated_at) : null
  useStatusItem(
    checking
      ? { text: "Checking" }
      : where
        ? { text: `Fix ${where.at} of ${where.of}` }
        : !open && checkedAt
          ? { text: `Checked ${clockWords(checkedAt * 1000)}` }
          : null,
  )

  // Narrower than the expanded width, what is open is a pushed screen; back goes one level up.
  const deeper = open !== null && ((open.place === "duplicates" && open.group) || (open.place === "accounts" && open.provider) || (open.place === "incidents" && open.flow))
  const back = useCallback(() => {
    setOpen((o) => {
      if (!o) return null
      if (o.place === "fix" && o.group) return { place: "later", group: o.group }
      if (o.place === "duplicates" && o.group) return { place: "duplicates" }
      if (o.place === "accounts" && o.provider) return { place: "accounts" }
      if (o.place === "incidents" && o.flow) return { place: "incidents" }
      return null
    })
  }, [])
  usePushedInPage(!frame.split && open !== null, back)
  // A pushed screen starts at its top; the page comes back where it was.
  const root = useRef<HTMLDivElement>(null)
  const kept = useRef(0)
  const screenKey = open ? JSON.stringify(open) : ""
  useLayoutEffect(() => {
    const column = root.current?.closest<HTMLElement>("[data-column]")
    if (!column) return
    if (screenKey) column.scrollTop = 0
    else column.scrollTop = kept.current
  }, [screenKey])
  const openThis = (next: Open) => {
    const column = root.current?.closest<HTMLElement>("[data-column]")
    if (!open && column) kept.current = column.scrollTop
    setOpen(next)
  }

  // --- acting on findings -----------------------------------------------------------------------
  const act = async (run: () => Promise<SecurityReport>): Promise<SecurityReport | null> => {
    setBusy(true)
    try {
      const r = await run()
      setReport(r)
      changed()
      return r
    } catch (e) {
      say(describeError(e))
      return null
    } finally {
      setBusy(false)
    }
  }
  const restore = (f: Finding) => {
    if (!f.item_id) return
    const id = f.item_id
    void act(() => client.securityRestore(id, f.key)).then((r) => r && say("It's back on the list"))
  }
  const dismiss = (f: Finding, until: number | null) => {
    // The next finding opens once this one leaves the list (brief H2).
    const next = nextAfter(ordered, f.id)
    const after = () => setOpen((o) => (o?.place === "fix" && o.finding === f.id ? (next ? { place: "fix", finding: next.id } : null) : o))
    if (f.alert !== null) {
      const seq = f.alert
      void act(() => client.securityDismissAlert(seq)).then((r) => {
        if (!r) return
        notify("Dismissed on all your devices")
        after()
      })
    } else if (f.item_id) {
      const id = f.item_id
      void act(() => client.securityDismiss(id, f.key, until)).then((r) => {
        if (!r) return
        // D132's words, with UNDO: the core brings it back.
        notify(until ? `Snoozed until ${fullDate(until)}` : "Dismissed on all your devices", {
          action: { label: "Undo", onClick: () => void act(() => client.securityRestore(id, f.key)) },
        })
        after()
      })
    }
  }

  const stepAction = (a: string) => {
    if (a === "check") void check()
    else if (a === "recovery_kit") (onRecovery ?? (() => go("settings-recovery")))()
    else onDevices()
  }

  // --- the lists --------------------------------------------------------------------------------
  const selectedFinding = open?.place === "fix" ? open.finding : null
  const selectedItem = open?.place === "item" ? open.item : null
  const openFinding = (f: Finding, group?: Later["key"]) => openThis({ place: "fix", finding: f.id, group })
  const openItem = (id: string) => openThis({ place: "item", item: id })
  const openLater = (l: Later) => {
    // The items that expire have a list of their own, soonest first.
    if (l.key === "expiring") go("expiring")
    // Beside the lists, and when there is only one, the first is open at once.
    else if (frame.split || l.findings.length === 1) openFinding(l.findings[0]!, l.findings.length > 1 ? l.key : undefined)
    else openThis({ place: "later", group: l.key })
  }
  const findingRows = (l: Later) => l.findings.map((f) => <FindingRow key={f.id} finding={f} selected={selectedFinding === f.id} onOpen={(x) => openFinding(x, l.key)} />)

  // Beside what is open: the same things in the same order, one short row each.
  const besideList = (
    <div className="flex flex-col gap-6">
      {health.needs.length > 0 && (
        <section aria-labelledby="beside-needs">
          <SectionHeader id="beside-needs" title="Needs you" />
          <ul aria-label="Needs you" className={rowList}>
            {health.needs.map((n) =>
              n.finding ? (
                <FindingRow key={n.id} finding={n.finding} selected={selectedFinding === n.finding.id} onOpen={(f) => openFinding(f)} />
              ) : n.item ? (
                <ListRow
                  key={n.id}
                  render={<li />}
                  metaStyle="plain"
                  selected={selectedItem === n.item.id}
                  title={n.item.title}
                  meta={(n.item.site ? hostOf(n.item.site) : n.item.subtitle) || kindWord(n.item.kind)}
                  status={attentionWord(n.item)}
                  onClick={() => openItem(n.item!.id)}
                />
              ) : null,
            )}
          </ul>
        </section>
      )}
      {health.later
        .filter((l) => l.findings.length > 0)
        .map((l) => (
          <section key={l.key} aria-labelledby={`beside-${l.key}`}>
            <SectionHeader id={`beside-${l.key}`} title={LATER_NAMES[l.key]} />
            <ul aria-label={LATER_NAMES[l.key]} className={rowList}>
              {findingRows(l)}
            </ul>
          </section>
        ))}
    </div>
  )

  // --- what opens ------------------------------------------------------------------------------
  const detail: ReactNode = !open ? null : open.place === "fix" ? (
    finding ? (
      <FindingDetail
        key={finding.id}
        finding={finding}
        playbook={playbooks ? (playbooks[finding.playbook] ?? null) : null}
        place={where}
        busy={busy}
        onDismiss={dismiss}
        onRestore={restore}
        onOpenItem={openItem}
        onDevices={() => onDevices()}
        onNotice={say}
      />
    ) : (
      <EmptyState overline="Health · fixed" title="Nothing open." body="That finding is no longer on the list." />
    )
  ) : open.place === "item" ? (
    <DetailPane
      key={open.item}
      id={open.item}
      rows={rows ?? []}
      onEdit={(item) => edit({ kind: item.template ?? item.kind, item })}
      onTrashed={() => {
        setOpen(null)
        reloadRows()
      }}
      onChanged={(text) => {
        reloadRows()
        say(text)
      }}
      onReplaced={(id, text) => {
        setOpen({ place: "item", item: id })
        reloadRows()
        say(text)
      }}
      onNotice={say}
    />
  ) : open.place === "duplicates" ? (
    group ? (
      <DuplicateDetail
        key={open.group}
        group={group}
        rows={rows ?? []}
        onChanged={() => {
          setOpen({ place: "duplicates" })
          dupes.reload()
          reloadRows()
        }}
        onOpen={openItem}
      />
    ) : null
  ) : open.place === "accounts" ? (
    provider ? (
      <AccountDetail
        key={provider.id}
        provider={provider}
        busy={federation.busy}
        onOpenItem={openItem}
        onPick={(item) => void federation.run((b) => b.federationSetAccount(provider.id, item), `That's your ${provider.name} account now`)}
      />
    ) : null
  ) : flow ? (
    <IncidentDetail key={flow.id} id={flow.id} onOpenItem={openItem} onAction={stepAction} onNotice={say} onProgress={incidents.reload} />
  ) : null

  const laterGroup = open?.place === "later" ? (health.later.find((l) => l.key === open.group) ?? null) : null
  const subList: ReactNode = !open ? null : open.place === "duplicates" ? (
    <DuplicatesList groups={dupes.groups} failed={dupes.failed} chosen={open.group ?? null} onChoose={(key) => openThis({ place: "duplicates", group: key })} onTryAgain={dupes.reload} />
  ) : open.place === "accounts" ? (
    <AccountsList
      map={federation.map}
      failed={federation.failed}
      busy={federation.busy}
      chosen={open.provider ?? null}
      onChoose={(id) => openThis({ place: "accounts", provider: id })}
      onRecord={(p, item) => void federation.run((b) => b.federationAccept(p.id, item), `Noted: you sign in to ${p.host} with ${p.provider_name}`)}
      onForget={(p) => void federation.run((b) => b.federationDismiss(p.id), "Forgotten")}
      onTryAgain={federation.reload}
    />
  ) : open.place === "incidents" ? (
    <IncidentsList list={incidents.list} failed={incidents.failed} chosen={open.flow ?? null} onChoose={(id) => openThis({ place: "incidents", flow: id })} onTryAgain={incidents.reload} />
  ) : open.place === "later" && !frame.split ? (
    laterGroup && (
      <div className="flex flex-col gap-4">
        <p className="type-ui text-text-secondary">{laterGroup.detail}</p>
        <ul aria-label={laterGroup.title} className={rowList}>
          {findingRows(laterGroup)}
        </ul>
      </div>
    )
  ) : (
    besideList
  )
  const subTitle = open?.place === "duplicates" ? "Duplicates" : open?.place === "accounts" ? "Accounts you sign in with" : open?.place === "incidents" ? "Something happened?" : laterGroup ? laterGroup.title : null

  // What waits on the person: under the page's head, or at the top of the detail when one is open (brief X3).
  const underHead = useNeedsYouUnderHead()
  const needsYou = useNeedsYouBlock()

  // --- one place open --------------------------------------------------------------------------
  if (open) {
    const nothing = (
      <EmptyState
        overline={subTitle ?? "Health"}
        title="Nothing open."
        body={open.place === "duplicates" ? "Pick a group to see it here." : open.place === "accounts" ? "Pick an account to see what hangs on it." : "Pick a guide to start it."}
      />
    )
    if (frame.split)
      return (
        <div ref={root} className="flex min-h-full items-stretch pt-4">
          <h1 className="sr-only">Health</h1>
          {/* The Items view's geometry (Desktop / 08 as 01 to 04): the list its full knob wide, 12 to the rule, 24 to the detail. */}
          <div className={`me-3 flex shrink-0 flex-col gap-6 ${frame.width === "wide" || frame.width === "ultrawide" ? "w-(--c-app-frame-list)" : "w-(--c-app-frame-list-compact)"}`}>
            {/* The way back: there is no line over the screen to do it (D1059). */}
            <div className="-ms-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>
                <Icon name="chevron--left" data-icon="inline-start" />
                Health
              </Button>
            </div>
            {subTitle && <h2 className="type-title">{subTitle}</h2>}
            {subList}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-6 ps-6 rule-l">
            {needsYou && <NeedsYouSlot />}
            {detail ?? nothing}
          </div>
        </div>
      )
    // Pushed (a phone, medium width): the detail when one is chosen, else the place's own list.
    return (
      <div ref={root} className="flex flex-col gap-6">
        <h1 className="sr-only">Health</h1>
        {deeper || open.place === "fix" || open.place === "item" ? (
          detail
        ) : (
          <>
            {subTitle && <h2 className={frame.phone ? "type-large-title" : "type-title"}>{subTitle}</h2>}
            {subList}
          </>
        )}
      </div>
    )
  }

  // --- the page -------------------------------------------------------------------------------
  const said = web && health.needs.length + health.later.length === 0 ? "Nothing needs you." : healthWords(health)
  const line = !rows || (!web && !report) ? (readError ? null : "Reading your health report") : checking ? `${said} Checking now.` : !web && checkedAt ? `${said} Checked ${ageWords(checkedAt)}.` : said
  // The report could not be read: nothing to say about passwords, never an all-clear (cross-app §9). The items
  // that wait and the protections that do not hang on it still show.
  const unread = !web && readError && !report

  return (
    <div ref={root} className={`mx-auto flex w-full max-w-190 flex-col gap-7 pb-12 ${frame.phone ? "" : "pt-8"}`}>
      {frame.phone ? (
        <header className="flex flex-col gap-1">
          <AppFramePageHead title="Health" actions={!web && !unread ? <IconButton label="Check now" icon="renew" variant="ghost" disabled={checking} onClick={() => void check()} /> : undefined} />
          {line && <p className="type-ui text-text-secondary">{line}</p>}
          {web && <p className="type-ui text-text-secondary">Checks for weak, reused and breached passwords are in the desktop app.</p>}
        </header>
      ) : (
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="type-title">Health</h1>
          {line && <p className="type-ui text-text-secondary">{line}</p>}
          {web && <p className="type-ui text-text-secondary">Checks for weak, reused and breached passwords are in the desktop app.</p>}
        </div>
        {!web && !unread && (
          <Button variant="ghost" size="sm" loading={checking} onClick={() => void check()}>
            <Icon name="renew" data-icon="inline-start" />
            Check now
          </Button>
        )}
      </header>
      )}
      {unread && (
        <Banner
          tone="critical"
          title="Couldn't read your health report."
          body={readError}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setReadError(null)
                setReads((n) => n + 1)
              }}
            >
              Try again
            </Button>
          }
        />
      )}
      {checkError && <Banner tone="critical" title="The check didn't finish." body={checkError} action={<Button variant="secondary" size="sm" onClick={() => void check()}>Try again</Button>} />}
      {underHead}
      {!web && !report && !readError && (
        <div aria-busy="true" aria-label="Reading your health report" className="flex flex-col">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      )}
      {health.needs.length > 0 && (
        <HealthSection id="needs-you" title="Needs you">
          <HealthCard label="Needs you" raised>
            {health.needs.map((n, i) => (
              <NeedRow key={n.id} need={n} first={i === 0} busy={busy} onOpen={() => (n.finding ? openFinding(n.finding) : n.item && openItem(n.item.id))} onDismiss={dismiss} onOpenItem={openItem} onDevices={() => onDevices()} onNotice={say} />
            ))}
          </HealthCard>
        </HealthSection>
      )}
      {health.later.length > 0 && (
        <HealthSection id="when-you-have-time" title="When you have time">
          <HealthCard label="When you have time">
            {health.later.map((l) => (
              <LinkRow key={l.key} title={l.title} detail={l.detail} onClick={() => openLater(l)} />
            ))}
          </HealthCard>
        </HealthSection>
      )}
      <HealthSection id="protections" title="Protections" foot={!web && <WhatIsChecked onSettings={() => go("settings-security-checks")} />}>
        <HealthCard label="Protections">
          <PqStatusLine onDevice={(id) => onDevices(id)} refresh={checks} />
          {backup && (
            <ProtectionRow
              on={backup.enabled && !backup.last_error && backup.last_success_at != null}
              label="Locked backups"
              value={!backup.enabled ? "Off" : backup.last_error ? "The last one didn't work" : backup.last_success_at ? rowDate(backup.last_success_at) : "None yet"}
              onClick={() => go("settings-backups")}
            />
          )}
          {!web && report && (
            <ProtectionRow
              on={report.breach.enabled && report.breach.checked_at !== null && !report.breach.message}
              label="Breach check of your passwords"
              value={!report.breach.enabled ? "Off" : report.breach.message ? "The last check didn't finish" : report.breach.checked_at ? rowDate(report.breach.checked_at) : "Not checked yet"}
              detail={report.breach.enabled ? (report.breach.message ?? undefined) : undefined}
              onClick={() => go("settings-security-checks")}
            />
          )}
          {!web && report && (
            <ProtectionRow
              on={report.alerts.account && report.alerts.checked_at !== null && !report.alerts.message}
              label="Sign-in alerts"
              value={!report.alerts.account ? "Needs an account" : report.alerts.message ? "Couldn't check" : report.alerts.checked_at ? rowDate(report.alerts.checked_at) : "Not checked yet"}
              detail={report.alerts.message ?? undefined}
            />
          )}
        </HealthCard>
      </HealthSection>
      <HealthSection id="more" title="More">
        <HealthCard label="More">
          <LinkRow title="Find duplicates" detail={duplicatesWords(dupes.groups)} onClick={() => openThis({ place: "duplicates" })} />
          {bridges && <LinkRow title="Accounts you sign in with" detail="What hangs on each one." onClick={() => openThis({ place: "accounts" })} />}
          {bridges && <LinkRow title="Something happened?" detail={flowsUnderWay(incidents.list) ?? "A lost phone, a break-in: steps for each."} onClick={() => openThis({ place: "incidents" })} />}
        </HealthCard>
      </HealthSection>
      {!web && dismissed.length > 0 && (
        <div className="rounded-xl rule-box">
          <ItemFold title="Dismissed" summary={`${countName(dismissed.length, "finding")} dismissed or snoozed`} open={showDismissed} onOpenChange={setShowDismissed}>
            <ul aria-label="Dismissed and snoozed" className="flex flex-col">
              {dismissed.map((f) => (
                <FindingRow key={f.id} finding={f} selected={false} onOpen={(x) => openFinding(x)} onRestore={restore} busy={busy} />
              ))}
            </ul>
          </ItemFold>
        </div>
      )}
      {!web && report && (
        <div className="flex flex-col gap-1">
          <p className="type-caption text-text-label">
            Two-step sign-in information for {report.directory.sites.toLocaleString("en-US")} sites comes from 2fa.directory ({report.directory.licence} licence), as of{" "}
            {dayOf(report.directory.date)}. It is built into Lockdown, so looking a site up tells no one which sites you use.
          </p>
          <GuideAttribution />
        </div>
      )}
    </div>
  )
}
