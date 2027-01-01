import { FieldRow, FilterChip, FilterChipGroup } from "@unicron/ui"

import { useRowSize } from "./setting-rows"

/** The ground the app is drawn on, in the words Settings uses: follow the device, or hold one. */
export type ThemeChoice = "system" | "stone" | "graphite"

/** Each choice and its word. Sean's rule for every app: System, Light, Dark. The stored names are older and stay. */
const CHOICES: ReadonlyArray<readonly [ThemeChoice, string]> = [
  ["system", "System"],
  ["stone", "Light"],
  ["graphite", "Dark"],
]

/**
 * Settings → Appearance → Theme (docs/plan/62-unicron-1-0.md §3, D1055):
 * one row, three chips, one of them on. Picking one changes the whole app
 * at once and says nothing more; there is nothing to save or to fail,
 * because the choice is kept on this device by whoever holds `value`
 * (next-themes on the desktop, apps/web/src/theme.ts in the web vault),
 * never in the vault's settings.
 */
export function ThemeSetting({ value, onChange }: { value: ThemeChoice; onChange: (choice: ThemeChoice) => void }) {
  return (
    <FieldRow size={useRowSize()} label="Theme"
      action={
        <FilterChipGroup label="Theme" value={value} onValueChange={(next) => onChange(next as ThemeChoice)}>
          {CHOICES.map(([choice, name]) => (
            <FilterChip key={choice} value={choice}>
              {name}
            </FilterChip>
          ))}
        </FilterChipGroup>
      }
    />
  )
}
