import { useState } from "react"

import { AppFrameTopRow, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, FloatButton, TopBar, useAppFrame, type NavMarkProp } from "@unicron/ui"

import { QuickCreateItems } from "@/features/vault/new-item-menu"

import { useHeldTopBarActions } from "./detail-bottom-row"

import { place, usePlaces } from "./places"

interface TopRowProps {
  /** Leaves a pushed place (Search, Sharing, Settings) for the section the person came from. */
  onLeave: () => void
  onLock: () => void
  /** Whose vault it is: the first letter on the way into Settings. */
  account: string
  /** Opens the list of every kind to make (a sheet on a phone). */
  onCreate: () => void
  /** Makes one of quick create's four kinds at once. */
  onQuickCreate: (template: string) => void
  /** The update mark on the way into Settings (cross-app decisions §3); found-5 fills it. */
  settingsMark?: NavMarkProp
}

/**
 * The phone's top row (the approved phone boards, D1065). On a section's
 * first screen there is no lockup: the page's large title has the row's
 * controls beside it, New item on Items and Codes, then the person's letter,
 * which opens Settings. Once the page has scrolled the frame shows the place
 * as a small centred title (the switcher, where the head is one) and draws a
 * hairline. A pushed screen gets the top bar instead: back, the title once
 * its own head has scrolled away (the large title collapses into it), the
 * actions the screen handed up (`useDetailTopBar`, up to two), and on
 * Settings the Lock button after them. On a short screen the frame keeps
 * the top bar at the top of the content and moves the row's buttons to the
 * trailing column.
 */
export function TopRow({ onLeave, onLock, account, onCreate, onQuickCreate, settingsMark }: TopRowProps) {
  const frame = useAppFrame()
  const { nav, go } = usePlaces()
  // What the pushed screen handed up for its top bar (edit, more): before Lock on Settings.
  const held = useHeldTopBarActions()
  if (!frame.phone) return null
  const lock = <FloatButton label="Lock" icon="locked" size="l" onClick={onLock} />
  const settingsActions = held ? (
    <>
      {held}
      {lock}
    </>
  ) : (
    lock
  )
  if (frame.detailOpen) {
    // An open item, or an open Settings section: back to its list.
    return (
      <AppFrameTopRow>
        <TopBar
          onBack={frame.back?.onBack}
          backLabel={frame.back?.label}
          // A pushed Settings section: the bar's small title is the section's own name, the screen's one h1
          // (brief 3.3: the large title collapses into it).
          title={nav.area === "settings" ? sectionTitle(nav.section) : undefined}
          titleAs={nav.area === "settings" ? "h1" : undefined}
          actions={nav.area === "settings" ? settingsActions : (held ?? undefined)}
        />
      </AppFrameTopRow>
    )
  }
  if (nav.area === "settings")
    return (
      <AppFrameTopRow>
        <TopBar onBack={onLeave} title={place("settings")?.label} titleAs="h1" actions={settingsActions} />
      </AppFrameTopRow>
    )
  if (nav.area === "search")
    return (
      <AppFrameTopRow>
        <TopBar onBack={onLeave} actions={held ?? undefined} />
      </AppFrameTopRow>
    )
  return (
    <AppFrameTopRow
      headed
      switcher={frame.head?.switcher}
      actions={
        <>
          {(nav.area === "vault" || nav.area === "codes") && <NewItem onCreate={onCreate} onQuickCreate={onQuickCreate} />}
          <FloatButton label="Settings" avatar={{ initials: (account.match(/[\p{L}\p{N}]/u)?.[0] ?? "L").toUpperCase() }} size="l" mark={settingsMark} onClick={() => go("settings")} />
        </>
      }
    />
  )
}

/** A press makes an item from the full list; a long press (or its keys, or a right click) opens quick create's four. */
function NewItem({ onCreate, onQuickCreate }: Pick<TopRowProps, "onCreate" | "onQuickCreate">) {
  const [quick, setQuick] = useState(false)
  const rail = useAppFrame().layout === "rail"
  return (
    <DropdownMenu
      open={quick}
      // Only the long press opens this menu; a plain press is the list of every kind.
      onOpenChange={(next, details) => (next && details.reason === "trigger-press" ? undefined : setQuick(next))}
    >
      <DropdownMenuTrigger
        render={
          <FloatButton
            label={quick ? "Close quick create" : "New item"}
            icon={quick ? "close" : "edit"}
            size="l"
            onClick={quick ? undefined : onCreate}
            onLongPress={() => setQuick(true)}
            longPressLabel="Quick create"
          />
        }
      />
      {/* On a short screen the button stands in the trailing column, so the menu opens beside it. */}
      <DropdownMenuContent width="auto" side={rail ? "left" : "bottom"} align="end" sideOffset={8} scrim aria-label="Quick create" data-quick-create="">
        <QuickCreateItems onPick={onQuickCreate} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The name of the Settings section that shows, as its row says it; Settings while none is open. */
function sectionTitle(section: string | undefined): string | undefined {
  return (section && place(`settings-${section}`)?.label) || place("settings")?.label
}
