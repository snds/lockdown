import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

import { NavItem, SearchField, SectionHeader, type NavMarkProp } from "@unicron/ui"

import { findSettings } from "@/features/settings/settings-index"

import { settingsSections, usePlaces, type SettingsSection, type Surface } from "./places"

/** A mark on a section's row: Recovery while the kit is untested, Updates while one is ready. */
export type SettingsMarks = Partial<Record<SettingsSection, NavMarkProp>>

const MarksContext = createContext<{ marks: SettingsMarks; setMarks: (marks: SettingsMarks) => void }>({ marks: {}, setMarks: () => {} })

/** Holds the marks the open Settings screen gives its sections, for the sidebar that lists them. */
export function SettingsMarksProvider({ children }: { children: ReactNode }) {
  const [marks, setMarks] = useState<SettingsMarks>({})
  const value = useMemo(() => ({ marks, setMarks }), [marks])
  return <MarksContext.Provider value={value}>{children}</MarksContext.Provider>
}

/** Says the sections' marks to the sidebar for as long as Settings is open. */
export function useSettingsMarks(marks: SettingsMarks | undefined) {
  const { setMarks } = useContext(MarksContext)
  // The marks are made again on every render: their words say whether they changed.
  const said = JSON.stringify(marks ?? {})
  useLayoutEffect(() => {
    setMarks(JSON.parse(said) as SettingsMarks)
    return () => setMarks({})
  }, [said, setMarks])
}

/** A section's one line, where the web vault's is its own. */
export function sectionLine(surface: Surface, section: SettingsSection | undefined, line: string | undefined): string | undefined {
  return surface === "web" && section === "general" ? "This web vault, and the way out of it." : line
}

/** "Find a setting": the field, and while something is typed what it finds, each a way to its section. */
export function FindSetting({ children }: { children?: ReactNode }) {
  const { surface, go } = usePlaces()
  const [query, setQuery] = useState("")
  const all = settingsSections(surface)
  const found = findSettings(
    surface,
    query,
    all.map((p) => ({ section: p.nav.section as SettingsSection, label: p.label, description: sectionLine(surface, p.nav.section, p.description) })),
  )
  const labelOf = (section: SettingsSection) => all.find((p) => p.nav.section === section)?.label ?? ""
  return (
    <>
      <SearchField aria-label="Find a setting" placeholder="Find a setting" value={query} onValueChange={setQuery} />
      {query.trim() ? (
        <div className="flex flex-col gap-1" role="region" aria-label="Settings found">
          <SectionHeader level={2} title="Found" count={found.length} />
          {found.length === 0 ? (
            <p className="type-body text-text-secondary py-3">No setting for {query.trim()}.</p>
          ) : (
            <ul role="list" className="flex flex-col gap-1">
              {found.map((f) => (
                <li key={`${f.section}:${f.name}`}>
                  <NavItem
                    label={f.name}
                    description={f.name === labelOf(f.section) ? undefined : labelOf(f.section)}
                    onClick={() => {
                      setQuery("")
                      go(`settings-${f.section}`)
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        children
      )}
    </>
  )
}

/**
 * The whole sidebar while Settings is open (the approved Settings board,
 * D1062): the way back to where the person was, then the sections, one of
 * them current. "Find a setting" stays, which the board doesn't draw.
 */
export function SettingsNav({ onBack }: { onBack: () => void }) {
  const { nav, surface, go } = usePlaces()
  const { marks } = useContext(MarksContext)
  const listed = settingsSections(surface)
  const shown = nav.section ?? listed[0]?.nav.section
  return (
    <div className="flex flex-col gap-3">
      <NavItem label="Back to Lockdown" icon="arrow--left" onClick={onBack} />
      <FindSetting>
        <nav aria-label="Settings sections" className="flex flex-col gap-0.5">
          {listed.map((p) => (
            <NavItem key={p.id} label={p.label} mark={p.nav.section && marks[p.nav.section]} current={p.nav.section === shown} onClick={() => go(p.id)} />
          ))}
        </nav>
      </FindSetting>
    </div>
  )
}
