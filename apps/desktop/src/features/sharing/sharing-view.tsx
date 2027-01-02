import { useCallback, useEffect, useRef, useState } from "react"

import { Banner, Button, EmptyState, IconButton, Skeleton, Tabs, TabsList, TabsTrigger, useAppFrame } from "@unicron/ui"

import { NeedsYouSlot } from "@/app/needs-you"
import { usePageHead } from "@/app/page-head"
import { membersPlace, usePlaces } from "@/app/places"
import { useSettings } from "@/app/settings"
import { describeError } from "@/core/client"
import type { ItemSummary } from "@/core/types"
import { useVaults } from "@/features/organization/vaults-context"

import { setShownGrant, useWantedGrant, wantGrant } from "./emergency-model"
import { EmergencyRequests, EmergencyTab } from "./emergency-section"
import { KeyChanges } from "./key-changes"
import { KeyResets } from "./key-resets"
import { LinksTab } from "./links-section"
import { InviteDialog, PeopleTab, YourCodeDialog } from "./people-section"
import { SharingPaused } from "./sharing-paused"
import { SharingHead } from "./sharing-panes"
import { useSharingClient, utf8, type SharingOverview } from "./sharing-client"
import { VaultsTab } from "./vault-sharing"

/** The part of Sharing a tab shows (redesign brief §3: People, Vaults, Links, Emergency are places). */
export type SharingSection = "people" | "vaults" | "links" | "emergency"

const SECTION_LABELS: Record<SharingSection, string> = { people: "People", vaults: "Vaults", links: "Links", emergency: "Emergency" }
const SECTIONS = Object.keys(SECTION_LABELS) as SharingSection[]

interface SharingViewProps {
  /** The tab showing. Left out: the view keeps its own, starting on People. */
  section?: SharingSection
  /** Picks another tab. With it, the tabs and a vault's members are places (found-3). */
  onSection?: (section: SharingSection) => void
  /** One shared vault's members (its id): the Vaults tab with that vault open (found-3's members place). */
  vault?: string
  /** The rows, for the titles of items shared one by one. */
  rows: ItemSummary[]
  onOpenItem: (id: string) => void
  /** Something changed what the vault holds (a vault opened, a share stopped): reload. */
  onChanged: () => void
  onNotice: (text: string) => void
}

/**
 * Sharing (the approved board, D1061): one column with its name, one line,
 * Your code and Invite someone, then four tabs, People · Vaults · Links ·
 * Emergency. What is opened from a tab takes the page. The tabs are found-3's places; a vault's members are its members
 * place. What waits on the person here (someone who reset their account,
 * needs-you row 6) is the block under the page head, or the strip on a
 * phone. Offline, the lists stay readable and each action that needs the
 * server is disabled with its reason; a split view shows its critical
 * Banner. Routine removals are text buttons: red is kept for the Question
 * (R12). Links and Emergency are edges-8's (doc 91).
 *
 * Nothing secret is drawn here except what a link or an answer holds,
 * which comes over one value at a time when the person asks.
 */
export function SharingView({ section, onSection, vault, rows, onOpenItem, onChanged, onNotice }: SharingViewProps) {
  const sharing = useSharingClient()
  const { settings } = useSettings()
  const { vaults, reload: reloadVaults } = useVaults()
  const { go } = usePlaces()
  const frame = useAppFrame()
  // What the shell puts under a page's head: its Banner, and what waits on the person.
  const { below } = usePageHead({ title: "Sharing" })
  const [ownTab, setOwnTab] = useState<SharingSection>("people")
  const tab = section ?? ownTab
  const routed = onSection !== undefined
  const [person, setPerson] = useState<string | null>(null)
  const [ownVault, setOwnVault] = useState<string | null>(null)
  const openVault = routed ? (vault ?? null) : ownVault
  const [overview, setOverview] = useState<SharingOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [showingCode, setShowingCode] = useState(false)
  const [grant, setGrant] = useState<string | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const wanted = useWantedGrant()

  const pick = (t: SharingSection) => (routed ? onSection(t) : setOwnTab(t))
  const selectVault = useCallback((id: string | null) => (routed ? go(id ? membersPlace(id) : "sharing-vaults") : setOwnVault(id)), [routed, go])

  const load = useCallback(() => {
    sharing
      .overview()
      .then((o) => {
        setOverview(o)
        setError(null)
      })
      .catch((e) => setError(describeError(e)))
  }, [sharing])
  // Read again after every sync, which a pull and "Check again" run (brief S1: a pull reads the overview again).
  const synced = rows.length === 0 ? null : rows
  useEffect(load, [load, synced])
  // On a phone the four tabs with their counts are wider than the screen: the row scrolls, and the
  // chosen tab is brought fully into view, so a tab cut at the edge is never the one you are on.
  const tabRow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabRow.current?.querySelector<HTMLElement>('[data-slot="tabs-trigger"][aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [tab])

  const setGrants = useCallback((emergency: SharingOverview["emergency"]) => setOverview((o) => (o ? { ...o, emergency } : o)), [])

  const changed = useCallback(() => {
    load()
    reloadVaults()
    onChanged()
  }, [load, reloadVaults, onChanged])

  // Something opened from a tab takes the page, at every width.
  const pushed =
    ((tab === "people" && person !== null) || (tab === "vaults" && openVault !== null) || (tab === "emergency" && grant !== null && Boolean(overview?.emergency.some((g) => g.grant_id === grant && g.mine))) || (tab === "links" && linkOpen))

  // A REVIEW on needs-you row 4: the Emergency tab, that grant open.
  const review = useCallback(
    (id: string) => {
      setGrant(id)
      if (routed) onSection("emergency")
      else setOwnTab("emergency")
    },
    [routed, onSection],
  )
  // One from another screen (the shell's watch) waits in the store until Sharing shows.
  useEffect(() => {
    if (!wanted) return
    review(wanted)
    wantGrant(null)
  }, [wanted, review])
  // Which grant is on screen, so its own row doesn't also wait.
  const shownGrant = tab === "emergency" ? grant : null
  useEffect(() => {
    setShownGrant(shownGrant)
    return () => setShownGrant(null)
  }, [shownGrant])

  const copyCode = async () => {
    if (!overview) return
    await sharing.copyLink(utf8(overview.fingerprint_qr), settings.clipboard_clear_secs)
  }

  return (
    <div className={`mx-auto flex w-full max-w-190 flex-col gap-6 pb-12 ${frame.phone ? "" : "pt-8"}`}>
      {!pushed && (
        <SharingHead
          phoneActions={
            <>
              {overview?.fingerprint && <IconButton label="Your code" icon="qr-code" variant="ghost" onClick={() => setShowingCode(true)} />}
              <IconButton label="Invite someone" icon="user--follow" variant="ghost" disabled={!overview} onClick={() => setInviting(true)} />
            </>
          }
        >
          {overview?.fingerprint && (
            <Button type="button" variant="ghost" onClick={() => setShowingCode(true)}>
              Your code
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={!overview} onClick={() => setInviting(true)}>
            Invite someone
          </Button>
        </SharingHead>
      )}
      {pushed && <h1 className="sr-only">Sharing</h1>}
      {pushed && <NeedsYouSlot />}
      {!pushed && (
        <div ref={tabRow} className="no-scrollbar overflow-x-auto">
          <Tabs value={tab} onValueChange={(v) => pick(v as SharingSection)}>
            <TabsList variant="line" aria-label="Sharing">
              {SECTIONS.map((s) => (
                <TabsTrigger key={s} value={s}>
                  {SECTION_LABELS[s]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}
      {!pushed && below}
      {error && overview && (
        <Banner
          tone="critical"
          title="Sharing didn't load."
          body={error}
          action={
            <Button type="button" variant="secondary" size="sm" onClick={load}>
              Try again
            </Button>
          }
        />
      )}
      {error && !overview && <EmptyState tone="critical" overline="Sharing" title="Sharing didn't load." body={error} actionLabel="Try again" onAction={load} />}
      {!overview && !error && (
        <div className="flex flex-col gap-2" aria-label="Loading Sharing">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      )}
      {overview && (
        <>
          <SharingPaused text={overview.paused} />
          {!overview.online && <Banner tone="info" size="compact" title="You're offline." body="Sharing needs the server." />}
          {failed && <Banner tone="critical" size="compact" title="Not done." body={failed} onDismiss={() => setFailed(null)} />}
          <KeyResets resets={overview.resets ?? []} online={overview.online} onChanged={changed} onNotice={onNotice} onError={setFailed} />
          <KeyChanges changes={overview.key_changes ?? []} online={overview.online && !overview.paused} onChanged={changed} onNotice={onNotice} onError={setFailed} />
          {tab === "people" && (
            <PeopleTab overview={overview} vaults={vaults} selected={person} onSelect={setPerson} onChanged={changed} onNotice={onNotice} onInvite={() => setInviting(true)} onOpenVaults={() => pick("vaults")} />
          )}
          {tab === "vaults" && (
            <VaultsTab
              overview={overview}
              vaults={vaults}
              rows={rows}
              selected={openVault}
              onSelect={selectVault}
              onOpenItem={onOpenItem}
              onOpenPeople={() => pick("people")}
              onChanged={changed}
              onNotice={onNotice}
              onError={setFailed}
            />
          )}
          {/* Needs-you row 4: a request for your vaults. The shell's EmergencyWatch does this on every other screen. */}
          <EmergencyRequests here grants={overview.emergency} online={overview.online && !overview.paused} onGrants={setGrants} onReview={review} onNotice={onNotice} onError={setFailed} />
          {tab === "links" && <LinksTab online={overview.online} onNotice={onNotice} onDetail={setLinkOpen} />}
          {tab === "emergency" && (
            <EmergencyTab
              grants={overview.emergency}
              contacts={overview.contacts}
              vaults={vaults}
              rows={rows}
              online={overview.online && !overview.paused}
              offline={!overview.online}
              selected={grant}
              onSelect={setGrant}
              onGrants={setGrants}
              onChanged={changed}
              onNotice={onNotice}
              onInvite={() => setInviting(true)}
            />
          )}
          <InviteDialog
            open={inviting}
            online={overview.online}
            paused={Boolean(overview.paused)}
            onClose={() => setInviting(false)}
            onFound={(c) => {
              setInviting(false)
              onNotice(`${c.login}'s keys checked out against the log`)
              changed()
              pick("people")
              setPerson(c.account_id)
            }}
          />
          <YourCodeDialog open={showingCode} overview={overview} onClose={() => setShowingCode(false)} onCopy={copyCode} />
        </>
      )}
    </div>
  )
}

/**
 * Sharing for a vault kept on this computer only (brief S1, docs/plan/39-first-run.md
 * §1.8): the whole page is one Empty State, no server words beyond it, and
 * SET UP SERVER, which opens Settings → Server.
 */
export function SharingLocalOnly() {
  const { go } = usePlaces()
  return (
    <div className="flex w-full flex-col gap-6">
      <h1 className="sr-only">Sharing</h1>
      <EmptyState
        overline="Sharing"
        title="Sharing needs a server."
        body="You and the people you share with need a server you can all reach."
        actionLabel="Set up server"
        onAction={() => go("settings-server")}
      />
    </div>
  )
}
