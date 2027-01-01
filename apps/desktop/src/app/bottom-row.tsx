import { AppFrameBottomRow, FloatButton, TabBar, TabBarItem, useAppFrame } from "@unicron/ui"

import type { HealthMark } from "@/features/security/health-model"

import { usePushed } from "./detail-bottom-row"
import { SECTIONS_BAR, sectionOf, usePlaces, type Section } from "./places"

interface BottomRowProps {
  /** What Health has to fix: a dot on its tab, in the worst one's colour. */
  health: HealthMark | null
  /** How many in Sharing wait on the person: an amber dot on its tab. */
  sharingMark: number
  /** A second tap on the active tab: back to its root, at the top, fetched again. */
  onReselect: (section: Section) => void
}

/**
 * The phone's bottom row (the approved phone boards, D1065): the tab bar of
 * Items, Codes, Health and Sharing, each with its name under its icon, and
 * Search at the end. A new item is made from the top of the page (`TopRow`).
 * Scrolled, the frame shrinks the bar to the active tab. Search keeps the
 * row with its button current and no tab active. A pushed screen (an item,
 * Settings) has no tab bar; its own row is `PushedBottomRow`, filled by the
 * screen (`useDetailBottomRow`). On a short screen the frame stands the row
 * in the trailing column with the tab bar turned vertical, and while the
 * on-screen keyboard is up the frame hides it.
 *
 * unicron's tab bar draws icons alone, so the names are drawn by
 * app-extension.css from `data-tab-label` (a gap noted in docs/plan/94).
 */
export function BottomRow({ health, sharingMark, onReselect }: BottomRowProps) {
  const frame = useAppFrame()
  const { nav, go } = usePlaces()
  const pushed = usePushed()
  if (!frame.phone || pushed) return null
  const searching = nav.area === "search"
  const marks = {
    health: health ? { square: true as const, label: health.label } : undefined,
    sharing: sharingMark > 0 ? { square: true as const, tone: "needs-you" as const, label: `${sharingMark} waiting on you` } : undefined,
  }
  return (
    <AppFrameBottomRow
      variant="tabs"
      tabs={
        <TabBar
          label="Sections"
          value={searching ? undefined : (sectionOf(nav) ?? undefined)}
          onValueChange={(id) => go(SECTIONS_BAR.find((s) => s.id === id)?.place ?? "all")}
          onReselect={(id) => onReselect(id as Section)}
        >
          {SECTIONS_BAR.map((s) => (
            <TabBarItem
              key={s.id}
              value={s.id}
              icon={s.icon}
              label={s.label}
              mark={s.id === "health" || s.id === "sharing" ? marks[s.id] : undefined}
              data-tab-label={s.label}
              data-health-level={s.id === "health" ? health?.level : undefined}
            />
          ))}
        </TabBar>
      }
      end={<FloatButton label="Search" icon="search" size="l" current={searching ? "page" : undefined} onClick={() => go("search")} />}
    />
  )
}
