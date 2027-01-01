import type { ReactNode } from "react"

import { AppFrameInset, AppFramePageHead, SettingsFrame, useAppFrame } from "@unicron/ui"

import { useCrumb } from "@/app/crumbs"
import { NeedsYouSlot, useNeedsYouBlock } from "@/app/needs-you"
import { useHasPageBar } from "@/app/page-head"
import { settingsSections, usePlaces, type SettingsSection } from "@/app/places"
import { FindSetting, sectionLine, useSettingsMarks, type SettingsMarks } from "@/app/settings-nav"
import { PageBar, PageColumn } from "@/components/master-detail"
import { UpdateBanner } from "@/features/updates/update-banner"

interface SettingsPlacesProps {
  /** A mark on a section's row: Recovery while the kit is untested, Updates while one is ready. */
  marks?: SettingsMarks
  /** The open section's content. */
  children: (shown: SettingsSection) => ReactNode
}

/** The sections that open with a sentence of their own, its actions beside it. */
const OWN_LINE = new Set<SettingsSection>(["devices", "status"])

/**
 * Settings as places (the approved Settings board, D1062): the sections
 * `places.ts` lists for this build, with the open one read from and written
 * to the shell's `Nav`. The desktop app and the web vault both mount it and
 * give it their own sections' content.
 *
 * - Beside the whole sidebar: the sidebar lists the sections (`SettingsNav`),
 *   and the page is one centred column under the bar "Settings | Backups".
 * - Beside the rail, and on a phone: unicron's `SettingsFrame`, "Find a
 *   setting" and the list, each section beside it or pushed.
 */
export function SettingsPlaces({ marks, children }: SettingsPlacesProps) {
  const { nav, surface, go } = usePlaces()
  const frame = useAppFrame()
  const needsYou = useNeedsYouBlock()
  const inSidebar = useHasPageBar()
  useSettingsMarks(marks)
  const listed = settingsSections(surface)
  const open = listed.find((p) => p.nav.section === nav.section)
  const shown = open ?? (frame.split || inSidebar ? listed[0] : undefined)
  const section = shown?.nav.section
  // The first section shows without being chosen: the breadcrumb still names it.
  useCrumb(frame.split && !open && shown ? [shown.label] : null)

  const content = section && (
    <>
      {/* What waits on the person, at the top of the section (brief X3), then an update that is ready. */}
      {needsYou && <NeedsYouSlot />}
      {section !== "updates" && <UpdateBanner />}
    </>
  )

  if (inSidebar && shown && section)
    return (
      <PageColumn>
        <PageBar lead="Settings" title={shown.label} />
        <div className="mx-auto flex w-full max-w-164 flex-col gap-6 pt-2 pb-12">
          {content}
          {!OWN_LINE.has(section) && <p className="type-ui text-text-secondary">{sectionLine(surface, section, shown.description)}</p>}
          {children(section)}
        </div>
      </PageColumn>
    )

  return (
    <SettingsFrame
      sections={listed.map((p) => ({
        value: p.nav.section as string,
        label: p.label,
        icon: p.icon,
        description: sectionLine(surface, p.nav.section, p.description),
        mark: p.nav.section ? marks?.[p.nav.section] : undefined,
      }))}
      value={open?.nav.section ?? null}
      onValueChange={(value) => go(value ? `settings-${value}` : "settings")}
      search={
        <div className="flex flex-col gap-6">
          <FindSetting />
        </div>
      }
      // The head stands over the 204 section list, so its title is display/compact, as Desktop / 12 draws it; lg would cut it.
      head={frame.phone ? undefined : <AppFramePageHead title="Settings" size="md" gap="sm" />}
    >
      {section ? (
        <AppFrameInset>
          {/* A section pushed at medium width: the frame's section head is a level below and no top bar names it,
              so the screen's one h1 is the section's name (brief 4.0). The phone's top bar carries it there. */}
          {open && !frame.split && !frame.phone && <h1 className="sr-only">{open.label}</h1>}
          <div className="flex flex-col gap-6">
            {content}
            {children(section)}
          </div>
        </AppFrameInset>
      ) : null}
    </SettingsFrame>
  )
}
