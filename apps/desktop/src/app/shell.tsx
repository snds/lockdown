import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"

import {
  AdaptiveMenu,
  AdaptiveMenuGroup,
  AdaptiveMenuItem,
  AdaptivePopover,
  AppFrame,
  AppFrameMain,
  AppFrameSidebar,
  AppFrameStatusLine,
  AppLockup,
  FilterChip,
  FilterChipGroup,
  IconButton,
  NavItem,
  NavSection,
  SidebarFoot,
  Toaster,
  useAppFrame,
  type AppFrameLayout,
  type IndicatorProp,
  type NavMarkProp,
  type SidebarFootProps,
} from "@unicron/ui"

import type { ItemSummary } from "@/core/types"
import type { HealthMark } from "@/features/security/health-model"
import { OrganizationNav } from "@/features/organization/organization-nav"
import { inScope } from "@/features/organization/org-model"
import { useVaults } from "@/features/organization/vaults-context"
import { isMac } from "@/features/palette/palette-model"
import { ItemEditor, type EditorTarget } from "@/features/vault/item-editor"
import { VIEW_LABELS, countTypes, countViews, type ListView } from "@/features/vault/list-model"
import { NewItemMenu } from "@/features/vault/new-item-menu"
import { AddCodeDialog } from "@/features/codes/codes-view"
import { codesChanged } from "@/features/codes/use-codes"
import { count as countWords, countdown } from "@/lib/format"

import { LockMark } from "@/components/lock-mark"

import { BannerSlot, useBannerShows, type BannerPlace } from "./banners"
import { BottomRow } from "./bottom-row"
import { CrumbProvider, useCrumbExtra } from "./crumbs"
import { PushedBottomRow, PushedChromeProvider } from "./detail-bottom-row"
import { useAppKeys } from "./keys"
import { KeysDialog } from "./keys-dialog"
import { NeedsYouStrip, useNeedsYouLater, useNeedsYouTop } from "./needs-you"
import { PageHeadProvider, type PageHeadFromShell } from "./page-head"
import {
  ASIDE_VIEWS,
  MAIN_VIEWS,
  MORE_VIEWS,
  PlacesProvider,
  SECTIONS_BAR,
  crumbsOf,
  currentRow,
  navFor,
  place,
  sectionOf,
  usePlaces,
  vaultPlace,
  viewIcon,
  type Nav,
  type PlacesValue,
  type Section,
  type Surface,
} from "./places"
import { SettingsMarksProvider, SettingsNav } from "./settings-nav"
import { ShellRefreshProvider, StatusLineItems, StatusStrip, WORK_WORDS, useStatusRow, useStay } from "./status"
import { TopRow } from "./top-row"

export type { Area, Nav, SettingsSection, SharingTab, Surface } from "./places"

interface AppShellProps {
  /** Which build this is: the desktop app or the web vault. It picks the places. */
  surface?: Surface
  nav: Nav
  onNavigate: (nav: Nav) => void
  /** The item rows, for the counts; `null` until they load (a count is never `00` for "not known yet"). */
  rows: ItemSummary[] | null
  onLock: () => void
  /** Who the vault belongs to, for the sidebar's foot: a name or a login. */
  account?: string
  /** When the vault locks itself, in words ("Locks in 4 min"), under the name. */
  locks?: string
  /** What the sidebar's foot says while nothing runs: when the last backup was, or the last sync. */
  kept?: string | null
  /** What Health's mark says: how many things need the person, in the worst one's colour. */
  health?: HealthMark | null
  /** What waits on the person in Sharing. */
  sharingMark?: number
  /** The update mark on the way into Settings (cross-app decisions §3); found-5 fills it. */
  settingsMark?: NavMarkProp
  /** An item was made or changed in the shell's editor: its id, and whether the core generated a value to copy. */
  onSaved: (id: string, generated: boolean) => void
  onNotice?: (text: string) => void
  /** Counts the asks for an empty login from outside the window; a new count opens one. */
  newLogin?: number
  /** A second tap on the active tab, after the shell went to its root and scrolled to the top: fetch again. */
  onRefresh?: () => void
  /** A sync the person asked for: a pull on Items, Codes and Sharing, and their "Check again" (brief 3.3). */
  onSync?: () => Promise<unknown>
  /** Health's CHECK NOW, for a pull on Health. */
  onCheck?: () => Promise<unknown>
  /** The end of the status line instead of the live status (`StatusProvider`): a test, a preview. */
  status?: ReactNode
  /** Pins the shell instead of taking the one the width picks: a test, a preview. */
  layout?: AppFrameLayout
  children: ReactNode
}

/** What the shell does for any screen. */
interface ShellValue {
  /** Opens the editor: a new item from a template, or an item to change. */
  edit: (target: EditorTarget) => void
  /** Opens Add a code, the paste form: where every "One-time code" in a create menu lands (Lockdown 2). */
  addCode: () => void
  /** Leaves Search for the place the person was before it: Items, Codes, Settings or any other (Lockdown 19). */
  leaveSearch: () => void
}

const ShellContext = createContext<ShellValue>({ edit: () => {}, addCode: () => {}, leaveSearch: () => {} })

/** The shell's editor, from any screen: `useShell().edit({ kind: "login", item: null, website })`. */
export function useShell(): ShellValue {
  return useContext(ShellContext)
}

/** A choice kept on this device, outside the vault (the sidebar's shape is not a secret and not a setting of the account). */
function useDeviceFlag(key: string, initial: boolean): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key)
      return stored === null ? initial : stored === "1"
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (next: boolean) => {
      setValue(next)
      try {
        window.localStorage.setItem(key, next ? "1" : "0")
      } catch {
        // Kept for this session only.
      }
    },
    [key],
  )
  return [value, set]
}

/**
 * Lockdown's shell, as one tree of unicron's frame parts (redesign brief §3
 * and X1, doc 64). The frame picks the shell from the window's width, so
 * nothing here is a media query:
 *
 *   compact  (under 600)   the phone's floating rows: New item and the
 *                          person's letter beside the title; the tab bar of
 *                          Items, Codes, Health and Sharing, and Search at the foot
 *   medium   (600 to 1023) the sidebar as its rail, one content column, a
 *                          pushed detail with its way back in the status line
 *   expanded (1024 up)     the sidebar, the status line, list beside detail
 *
 * Where the sidebar's groups don't show (the phone, the rail) the page
 * head is the switcher and the chip row picks the view. Every place is in
 * `places.ts`; everything here reads that table.
 */
export function AppShell({ surface = "desktop", nav, onNavigate, rows, onLock, account = "Lockdown", locks, kept = null, health = null, sharingMark = 0, settingsMark, onSaved, onNotice, newLogin = 0, onRefresh, onSync, onCheck, status, layout, children }: AppShellProps) {
  const [editor, setEditor] = useState<EditorTarget | null>(null)
  const [creating, setCreating] = useState(false)
  // The sidebar as its rail by choice (⌘\), kept on this device.
  const [collapsed, setCollapsed] = useDeviceFlag(SIDEBAR_KEY, false)
  const { vaults } = useVaults()
  const needsYou = useNeedsYouTop().top !== null
  // What can wait (the reminders) is a count in the needs-you tone on the way into Settings, everywhere;
  // its block shows on the home screen only (the cross-app rule). It outranks the update's quiet square.
  const later = useNeedsYouLater()
  const settingsMarkShown: NavMarkProp | undefined = later > 0 ? { count: later, tone: "needs-you", label: `${later} waiting on you` } : settingsMark

  const go = useCallback(
    (id: string) => {
      const to = navFor(id)
      if (to) onNavigate(to)
    },
    [onNavigate],
  )
  const places = useMemo<PlacesValue>(() => ({ nav, surface, go, navigate: onNavigate }), [nav, surface, go, onNavigate])


  // The section the person was last in: where Back goes from Search, Sharing and Settings on a phone.
  const section = sectionOf(nav)
  const lastSection = useRef<Nav>({ area: "vault", view: "all" })
  useEffect(() => {
    if (section) lastSection.current = nav
  }, [section, nav])
  const leave = useCallback(() => onNavigate(lastSection.current), [onNavigate])
  // The place before Search, whatever it was (Codes, Settings, a list): where Escape in Search goes back to.
  const beforeSearch = useRef<Nav>({ area: "vault", view: "all" })
  useEffect(() => {
    if (nav.area !== "search") beforeSearch.current = nav
  }, [nav])
  // The place before Settings: where "Back to Lockdown" goes.
  const beforeSettings = useRef<Nav>({ area: "vault", view: "all" })
  useEffect(() => {
    if (nav.area !== "settings" && nav.area !== "search") beforeSettings.current = nav
  }, [nav])
  const leaveSettings = useCallback(() => onNavigate(beforeSettings.current), [onNavigate])
  const leaveSearch = useCallback(() => onNavigate(beforeSearch.current), [onNavigate])

  // `/` Search, ⌘, (Ctrl+,) Settings, ⌘⇧L Lock and `?` the keys list, from anywhere but a field or an open layer (brief X6).
  const [keysOpen, setKeysOpen] = useState(false)
  useAppKeys({ search: () => go("search"), settings: () => go("settings"), keys: () => setKeysOpen(true), lock: onLock })

  // "One-time code" opens the paste form, not the empty editor (Lockdown 2): the one way in on a phone.
  const [addingCode, setAddingCode] = useState(false)
  const shell = useMemo<ShellValue>(() => ({ edit: setEditor, addCode: () => setAddingCode(true), leaveSearch }), [leaveSearch])
  // A new item is filed where the list is looking (the scope when New item was pressed).
  const create = (kind: string) =>
    kind === "code" ? setAddingCode(true) : setEditor({
      kind,
      item: null,
      vaultId: nav.scope?.vault ?? vaults.find((v) => v.folders.some((f) => f.id === nav.scope?.folder))?.id,
      folder: nav.scope?.folder,
      tags: nav.scope?.tag ? [nav.scope.tag] : undefined,
    })

  // Asked for from outside the window (the browser extension): each ask opens one empty login.
  const asked = useRef(newLogin)
  const createRef = useRef(create)
  useLayoutEffect(() => {
    createRef.current = create
  })
  useEffect(() => {
    if (newLogin === asked.current) return
    asked.current = newLogin
    createRef.current("login")
  }, [newLogin])

  // What a pull runs on the place showing, and its plain path, "Check again" (brief 3.3): a sync on
  // Items, Codes and Sharing; CHECK NOW on Health (its own button is the plain path there).
  const refresh = section === "health" ? onCheck : nav.area === "vault" || nav.area === "codes" || nav.area === "sharing" ? onSync : undefined

  const reselect = (id: Section) => {
    go(SECTIONS_BAR.find((s) => s.id === id)?.place ?? "all")
    const column = document.querySelector("[data-column][data-shown]")
    if (column) column.scrollTop = 0
    onRefresh?.()
  }

  return (
    <PlacesProvider value={places}>
      <ShellContext.Provider value={shell}>
        <CrumbProvider>
          <SettingsMarksProvider>
          <PushedChromeProvider>
          <ShellRefreshProvider value={refresh}>
          <AppFrame layout={layout}>
            <Sidebar collapsed={collapsed} onCollapsedChange={setCollapsed} rows={rows} health={health} sharingMark={sharingMark} settingsMark={settingsMarkShown} account={account} locks={locks} kept={kept} onCreate={() => setCreating(true)} onLeaveSettings={leaveSettings} />
            <StatusLine collapsed={collapsed}>{status ?? <StatusLineItems />}</StatusLine>
            <TopRow onLeave={leave} onLock={onLock} account={account} onCreate={() => setCreating(true)} onQuickCreate={create} settingsMark={settingsMarkShown} />
            <AppFrameMain>
              <VaultListHead collapsed={collapsed} rows={rows} onCheckAgain={refresh === onSync ? onSync : undefined}>
                {children}
              </VaultListHead>
            </AppFrameMain>
            {/* The strip's slot: a needs-you first (brief X3), the live status otherwise (X2). */}
            <NeedsYouStrip />
            <StatusStrip outranked={needsYou} />
            <BottomRow health={health} sharingMark={sharingMark} onReselect={reselect} />
            <PushedBottomRow />
            <CreateMenu open={creating} onOpenChange={setCreating} onPick={create} onNotice={onNotice} rows={rows} />
            {/* Inside the frame, so it places toasts: the content's bottom left on a desktop, the strip's slot on a phone. */}
            <Toaster />
          </AppFrame>
          </ShellRefreshProvider>
          </PushedChromeProvider>
          </SettingsMarksProvider>
          <KeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
          <AddCodeDialog
            open={addingCode}
            logins={(rows ?? []).filter((r) => r.kind === "login" && r.state === "live")}
            onClose={() => setAddingCode(false)}
            onAdded={() => {
              setAddingCode(false)
              onRefresh?.()
              codesChanged()
              go("codes")
            }}
          />
          <ItemEditor
            target={editor}
            onClose={() => setEditor(null)}
            onSaved={(id, generated) => {
              setEditor(null)
              onSaved(id, generated)
            }}
          />
        </CrumbProvider>
      </ShellContext.Provider>
    </PlacesProvider>
  )
}

/** The sidebar's groups show: the expanded width with the sidebar not collapsed. Otherwise the page head switches and the chips pick the view. */
function useSidebarGroups(collapsed: boolean): boolean {
  const frame = useAppFrame()
  return frame.layout === "expanded" && !collapsed && !frame.sidebarRail
}

const SIDEBAR_KEY = "lockdown.sidebar.collapsed"
const MORE_KEY = "lockdown.sidebar.more"

interface SidebarProps {
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
  rows: ItemSummary[] | null
  health: HealthMark | null
  sharingMark: number
  settingsMark?: NavMarkProp
  account: string
  locks?: string
  kept: string | null
  onCreate: () => void
  onLeaveSettings: () => void
}

/**
 * The desktop's navigation column (the approved Vault board, D1054), 240
 * wide and edge to edge: the lockup with New item beside it; Search, All
 * items, Favorites, Health and Sharing; the kinds; the vaults. A row says
 * its name and nothing else, except where something waits: Health's number
 * and Sharing's dot. The foot says what is happening or how the vault is
 * kept, whose it is, when it locks, and leads to Settings. There is no Lock
 * button: the vault locks by the person's rules, by ⌘⇧L and from ⌘K.
 * Exactly one row is current: the deepest real place. At medium width, or
 * collapsed by choice (⌘\), the frame draws it as its rail of Search,
 * Items, Codes and Health; the rest is behind the page head.
 */
function Sidebar({ collapsed, onCollapsedChange, rows, health, sharingMark, settingsMark, account, locks, kept, onCreate, onLeaveSettings }: SidebarProps) {
  const { nav, go, navigate } = usePlaces()
  const frame = useAppFrame()
  const [drawer, setDrawer] = useState(false)
  const [moreOpen, setMoreOpen] = useDeviceFlag(MORE_KEY, false)
  // The whole sidebar shows: at the expanded width, and in the drawer the rail opens at medium width.
  const groups = useSidebarGroups(collapsed) || (drawer && !frame.phone)
  const current = currentRow(nav)
  const counts = useMemo(() => (rows ? countViews(rows) : null), [rows])
  const row = (v: ListView, level = 0) => <NavItem key={v} label={VIEW_LABELS[v]} icon={viewIcon(v)} level={level} current={current === v} onClick={() => go(v)} />
  const more = MORE_VIEWS.filter((v) => (counts?.[v] ?? 0) > 0)
  // More is open when the person left it open, and always while the place showing is inside it.
  const inMore = [...MORE_VIEWS, ...ASIDE_VIEWS].includes(current as ListView)
  const healthMark = health ?? undefined
  const section = sectionOf(nav)
  const status = useFootStatus(kept)
  // In Settings the whole sidebar is the list of its sections, and the open one is the current row (D1062).
  const inSettings = groups && nav.area === "settings"

  return (
    <AppFrameSidebar
      flush
      label="Sidebar"
      lockup={<AppLockup name="Lockdown" mark={<LockMark />} />}
      action={inSettings ? undefined : { label: "New item", icon: "edit", onClick: onCreate }}
      footer={
        <SidebarFoot
          status={status}
          account={{ name: account, initials: (account.match(/[\p{L}\p{N}]/u)?.[0] ?? "L").toUpperCase(), meta: locks }}
          settings={{ onClick: () => go("settings"), current: current === "settings" && !inSettings, indicator: indicatorOf(settingsMark), shortcut: isMac() ? "⌘," : "Ctrl+," }}
        />
      }
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      drawerOpen={drawer}
      onDrawerOpenChange={setDrawer}
      // No `windowButtons`: the desktop window keeps the system's title bar (src-tauri sets no overlay), so the
      // macOS window buttons are above the lockup, not over it. It is this one prop when the title bar becomes the app's.
    >
      {inSettings ? (
        <SettingsNav onBack={onLeaveSettings} />
      ) : groups ? (
        <>
          <div className="flex flex-col gap-0.5">
            <NavItem label="Search" icon="search" current={current === "search"} mark={{ keys: "/" }} onClick={() => go("search")} />
            {row("all")}
            {row("favourites")}
            <NavItem label="Health" icon={place("health")?.icon} current={current === "health"} mark={healthMark} data-health-level={health?.level} onClick={() => go("health")} />
            <NavItem
              label="Sharing"
              icon={place("sharing")?.icon}
              current={current === "sharing"}
              mark={sharingMark > 0 ? { state: "needs-you", label: `${sharingMark} waiting on you` } : undefined}
              onClick={() => go("sharing")}
            />
          </div>
          <NavSection title="Kinds" tree>
            {MAIN_VIEWS.filter((v) => v !== "favourites").map((v) => row(v))}
            {rows && rows.length > 0 && (
              // The kinds the vault holds beside the five, then what is kept aside.
              <NavItem label={more.length > 0 ? `${more.length} more ${more.length === 1 ? "kind" : "kinds"}` : "More"} expanded={moreOpen || inMore} onExpandedChange={setMoreOpen} icon="overflow-menu--horizontal" />
            )}
            {rows && rows.length > 0 && (moreOpen || inMore) && [...more, ...ASIDE_VIEWS].map((v) => row(v, 1))}
          </NavSection>
          <OrganizationNav rows={rows ?? []} nav={nav} onNavigate={navigate} />
        </>
      ) : (
        // The rail: Search and the four sections. Views and vaults are behind the page head there.
        <>
          <NavItem label="Search" icon="search" current={current === "search"} mark={{ keys: "/" }} onClick={() => go("search")} />
          {SECTIONS_BAR.map((s) => (
            <NavItem key={s.id} label={s.label} icon={s.icon} current={section === s.id && current !== "search"} mark={s.id === "health" ? healthMark : s.id === "sharing" && sharingMark > 0 ? { state: "needs-you", label: `${sharingMark} waiting on you` } : undefined} data-health-level={s.id === "health" ? health?.level : undefined} onClick={() => go(s.place)} />
          ))}
        </>
      )}
    </AppFrameSidebar>
  )
}

/** Settings' mark as the foot's button draws it: a dot with its words. */
function indicatorOf(mark: NavMarkProp | undefined): IndicatorProp | undefined {
  if (mark === undefined || typeof mark === "number") return mark ? { kind: "unread", count: mark } : undefined
  if ("count" in mark) return { kind: mark.tone === "needs-you" ? "attention" : "unread", count: mark.count, said: mark.label }
  if ("square" in mark) return { kind: mark.tone === "needs-you" ? "attention" : "unread", said: mark.label }
  return undefined
}

/**
 * The foot's one line: the idle lock's last seconds with the way to stay,
 * then the work that runs, then how the vault is kept. A screen's own line
 * stays on the status line of the screens that still have one.
 */
function useFootStatus(kept: string | null): SidebarFootProps["status"] {
  const row = useStatusRow()
  const stay = useStay()
  if (row?.kind === "idle") return { icon: "locked", text: `Locking in ${countdown(row.left)} · Stay unlocked`, onClick: stay }
  if (row?.kind === "work") return { icon: "renew", text: WORK_WORDS[row.work].line }
  return kept ? { icon: "checkmark", text: kept } : undefined
}

/**
 * The top line of the screens whose approved board isn't built yet, and of
 * every screen beside the rail: the breadcrumb as links, with what the open
 * screen added through `useCrumb`. At medium width a pushed detail's back
 * button takes its leading slot; the frame does that. The lists beside the
 * whole sidebar have their own bar instead (D1054), and the sidebar's foot
 * says what runs.
 */
function StatusLine({ collapsed, children }: { collapsed: boolean; children?: ReactNode }) {
  const { nav, go } = usePlaces()
  const { vaults } = useVaults()
  const extra = useCrumbExtra()
  const groups = useSidebarGroups(collapsed)
  // The boards of these have no line over them (D1054, D1059, D1060, D1061, D1062).
  if (groups && (nav.area === "vault" || nav.area === "security" || nav.area === "codes" || nav.area === "sharing" || nav.area === "settings")) return null
  const crumbs = crumbsOf(nav, vaults, extra).map((c) => ({ label: c.label, onClick: c.place ? () => go(c.place as string) : undefined }))
  return (
    <AppFrameStatusLine crumbs={crumbs} className="h-12 ps-8 pe-6 pt-0">
      {children}
    </AppFrameStatusLine>
  )
}

/** The control the frame drew that a layer stands by: the sidebar's primary (full width, or the rail's icon), found, not held. */
const sidebarCreate = () => [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-sidebar-head"] button')].findLast((el) => el.offsetParent !== null) ?? null
const pageHead = () => [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-page-head"] [data-slot="page-head"]')].find((el) => el.offsetParent !== null) ?? null

/**
 * Where a control the frame drew is, while a layer that belongs to it is
 * open. A menu or a popover needs a trigger to stand by, and the frame
 * draws these controls itself; so an unseen trigger is laid over the
 * control while the layer is open.
 */
function useBoxOf(find: () => HTMLElement | null, open: boolean): CSSProperties {
  const [box, setBox] = useState<CSSProperties>({})
  useLayoutEffect(() => {
    if (!open) return
    const r = find()?.getBoundingClientRect()
    setBox(r ? { left: r.left, top: r.top, width: r.width, height: r.height } : {})
    // `find` reads the document; it is the same question every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return { position: "fixed", pointerEvents: "none", opacity: 0, ...box }
}

/**
 * The list of every kind to make, opened by the sidebar's NEW ITEM, the
 * rail's create button and the phone's: a menu under the button on a
 * desktop, a sheet on a phone.
 */
function CreateMenu({ open, onOpenChange, onPick, onNotice, rows }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (template: string) => void; onNotice?: (text: string) => void; rows: ItemSummary[] | null }) {
  const box = useBoxOf(sidebarCreate, open)
  return <NewItemMenu open={open} onOpenChange={onOpenChange} onPick={onPick} onNotice={onNotice} rows={rows} trigger={<button type="button" aria-hidden="true" tabIndex={-1} style={box} />} />
}

/**
 * The Items head where the sidebar's groups don't show (brief X1): the
 * shell lays the scope and type count over the screen's own head as its
 * overline, makes the whole head the switcher, and puts the chip row under
 * it. At the expanded width with the sidebar open, a screen's head is its own.
 */
function VaultListHead({
  collapsed,
  rows,
  onCheckAgain,
  children,
}: {
  collapsed: boolean
  rows: ItemSummary[] | null
  /** The place's plain sync: "Check again" in its head (Items, Codes, Sharing). */
  onCheckAgain?: () => Promise<unknown>
  children: ReactNode
}) {
  const { nav, go, navigate } = usePlaces()
  const frame = useAppFrame()
  const { vaults } = useVaults()
  const groups = useSidebarGroups(collapsed)
  const [switching, setSwitching] = useState(false)
  const items = nav.area === "vault" && sectionOf(nav) === "items"
  const box = useBoxOf(pageHead, switching)
  const chipBox = useRef<HTMLDivElement | null>(null)
  const scoped = useMemo(() => (rows && nav.scope ? inScope(rows, nav.scope, vaults) : rows), [rows, nav.scope, vaults])
  const counts = useMemo(() => (scoped ? countViews(scoped) : null), [scoped])
  const types = useMemo(() => (scoped ? countTypes(scoped) : null), [scoped])

  // The Banners of the place (brief X2): a critical one at the top of Items and Sharing, the news on All items.
  const bannerPlace: BannerPlace | null = items ? (nav.view === "all" && !nav.scope ? "all-items" : "items") : nav.area === "sharing" ? "sharing" : null
  const bannerShows = useBannerShows(bannerPlace ?? "items") && bannerPlace !== null
  const banner = bannerShows && bannerPlace ? <BannerSlot place={bannerPlace} /> : undefined
  const checkAgain = onCheckAgain ? <IconButton label="Check again" icon="renew" variant="ghost" onClick={() => void onCheckAgain()} /> : undefined

  // A chip whose view is empty here is left out of the row (brief X1) and listed under MORE instead, so no
  // view the sidebar offers is out of reach where the sidebar's groups don't show. Codes is its own tab.
  const main = MAIN_VIEWS.filter((v) => v !== "codes")
  const chips: ListView[] = ["all", ...main.filter((v) => (counts?.[v] ?? 0) > 0)]
  const more = [...main.filter((v) => !chips.includes(v)), ...MORE_VIEWS.filter((v) => (counts?.[v] ?? 0) > 0)]
  // A view from More joins the row while it is the one showing.
  if (!chips.includes(nav.view)) chips.push(nav.view)
  // Only whole chips: the row keeps All and the one showing, then as many of the rest, in order, as fit beside
  // MORE; the others are listed under MORE. No chip is cut under the trigger (brief X1).
  const chipFit = useChipFit(chipBox, chipKey(chips, nav.view))
  const shownChips = chipFit && chipFit.key === chipKey(chips, nav.view) ? (chipFit.shown as ListView[]) : chips
  const moreViews = [...chips.filter((v) => !shownChips.includes(v)), ...more]

  if (groups || !items) {
    const own: PageHeadFromShell | null = banner || checkAgain || groups ? { below: banner, actions: checkAgain, bar: groups } : null
    return <PageHeadProvider value={own}>{children}</PageHeadProvider>
  }

  // The scope as the breadcrumb names it, without its group: `FAMILY // FINANCE`, `#WORK`.
  const scopeWords = nav.scope
    ? crumbsOf({ area: "vault", view: "all", scope: nav.scope }, vaults)
        .slice(1)
        .map((c) => c.label)
        .join(" · ")
    : ""
  const scopeName = scopeWords || "All vaults"
  // A sideways swipe (or an arrow key on the head) steps the scope: All vaults, then each vault.
  const stops = ["all", ...vaults.map((v) => vaultPlace(v.id))]
  const at = Math.max(0, stops.indexOf(nav.scope?.vault ? vaultPlace(nav.scope.vault) : "all"))
  const step = (by: number) => {
    const next = stops[(at + by + stops.length) % stops.length]
    if (next) go(next)
  }
  const pick = (view: ListView) => navigate({ ...nav, area: "vault", view })

  // A phone ends the row with what the list adds (its sort), since the title's row has New item and Settings.
  const chipRow = (end?: ReactNode) => (
    <div className="flex min-w-0 items-center gap-1">
    <div ref={chipBox} className="min-w-0 flex-1">
      <FilterChipGroup
        type="single"
        scroll
        label="Show"
        value={nav.view}
        onValueChange={(v) => pick(v as ListView)}
        action={
          <AdaptiveMenu
            title="Show"
            overline={`Items · ${scopeName}`}
            align="end"
            trigger={
              <FilterChip kind="trigger" aria-label="More kinds and lists">
                More
              </FilterChip>
            }
          >
            {moreViews.length > 0 && (
              <AdaptiveMenuGroup label={`Types ${countWords(moreViews.length)}`}>
                {moreViews.map((v) => (
                  <AdaptiveMenuItem key={v} icon={viewIcon(v)} count={counts?.[v]} current={nav.view === v} onSelect={() => pick(v)}>
                    {VIEW_LABELS[v]}
                  </AdaptiveMenuItem>
                ))}
              </AdaptiveMenuGroup>
            )}
            <AdaptiveMenuGroup label="Kept aside">
              {ASIDE_VIEWS.map((v) => (
                <AdaptiveMenuItem key={v} icon={viewIcon(v)} count={counts?.[v]} current={nav.view === v} onSelect={() => pick(v)}>
                  {VIEW_LABELS[v]}
                </AdaptiveMenuItem>
              ))}
            </AdaptiveMenuGroup>
          </AdaptiveMenu>
        }
      >
        {shownChips.map((v) => (
          // Only the active chip shows its count, and none does on a phone.
          <FilterChip key={v} value={v} count={nav.view === v && counts && !frame.phone ? countWords(counts[v]) : undefined}>
            {v === "all" ? "All" : VIEW_LABELS[v]}
          </FilterChip>
        ))}
      </FilterChipGroup>
    </div>
    {end}
    </div>
  )
  const head: PageHeadFromShell = {
    // A phone names the vault alone (D1065): the chips say what of it shows.
    overline: frame.phone ? undefined : types === null ? scopeName : `${scopeName} · ${countWords(types)} ${types === 1 ? "type" : "types"}`,
    title: frame.phone ? scopeName : nav.view === "all" ? "Items" : VIEW_LABELS[nav.view],
    count: counts && !frame.phone ? counts[nav.view] : undefined,
    switcher: { label: "Switch vault", "aria-haspopup": "dialog", onClick: () => setSwitching(true), onSwipe: (direction) => step(direction === "next" ? 1 : -1) },
    // The chips belong to the head; a Banner sits under them, at the top of the list (brief X2).
    below: (end) =>
      banner ? (
        <div className="flex flex-col gap-4">
          {chipRow(end)}
          {banner}
        </div>
      ) : (
        chipRow(end)
      ),
    actions: checkAgain,
  }

  return (
    <PageHeadProvider value={head}>
      {children}
      <AdaptivePopover
        open={switching}
        onOpenChange={setSwitching}
        overline={`Vaults · ${countWords(vaults.length)}`}
        title="Switch vault"
        align="start"
        height={frame.phone ? "content" : undefined}
        trigger={<button type="button" aria-hidden="true" tabIndex={-1} style={box} />}
      >
        <div className="flex flex-col gap-6">
          <OrganizationNav variant="switcher" rows={rows ?? []} nav={nav} onNavigate={navigate} onPicked={() => setSwitching(false)} />
        </div>
      </AdaptivePopover>
    </PageHeadProvider>
  )
}


/** The chips and the one showing, as one key: a new set is measured again. */
const chipKey = (chips: readonly string[], active: string) => `${active}|${chips.join(",")}`

/**
 * Which chips of the phone's row fit whole beside MORE (brief X1). The row is
 * drawn with every chip, measured, then drawn with the ones that fit: All and
 * the one showing first, then the rest in order while there is room. Measured
 * again when the set (`key`) or the width changes. Without a layout (no
 * width) every chip stays.
 */
function useChipFit(box: React.RefObject<HTMLDivElement | null>, key: string): { key: string; shown: string[] } | null {
  const [fit, setFit] = useState<{ key: string; shown: string[] } | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => setWidth(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  })
  // A new width measures every chip again.
  useLayoutEffect(() => setFit(null), [width])
  useLayoutEffect(() => {
    // Measured for this set already: the row shows the ones that fit.
    if (fit?.key === key) return
    const list = box.current?.querySelector<HTMLElement>('[data-slot="filter-chip-list"]')
    if (!list) return
    const room = list.clientWidth
    if (room === 0) return
    const chips = Array.from(list.querySelectorAll<HTMLElement>('[data-slot="filter-chip"][data-value]'))
    const values = chips.map((c) => c.dataset.value ?? "")
    const active = chips.find((c) => c.hasAttribute("data-active"))?.dataset.value ?? values[0] ?? ""
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0
    const widthOf = new Map(chips.map((c) => [c.dataset.value ?? "", c.getBoundingClientRect().width]))
    const keep = new Set([values[0] ?? "", active])
    let used = [...keep].reduce((sum, v, i) => sum + (widthOf.get(v) ?? 0) + (i > 0 ? gap : 0), 0)
    for (const v of values) {
      if (keep.has(v)) continue
      const w = (widthOf.get(v) ?? 0) + gap
      // A hard stop at the first chip that does not fit: the row keeps its order, and the rest are under MORE.
      if (used + w > room) break
      keep.add(v)
      used += w
    }
    setFit({ key, shown: values.filter((v) => keep.has(v)) })
  }, [box, fit, key])
  return fit
}
