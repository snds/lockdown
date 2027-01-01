// Steps the shell owns (foundation): the waits every state shares, the way
// to a place, the lock, and the gate's answer. A state of any lane reaches a
// place through `go`, so when the navigation changes only this file does.
//
// The shell is one of three (doc 64): the sidebar at the expanded width, its
// rail at medium width, the phone's floating rows under 600 px. A place is
// reached a different way in each, so `go` looks at what is drawn and takes
// that shell's path. A state's steps stay the same list at every width.

import { runSteps } from "../../harness/driver"
import type { Step } from "../../harness/types"

/** Any open dialog or alert. */
export const DIALOG: Step = { see: '[role="dialog"], [role="alertdialog"]' }
/** Any open menu. */
export const MENU: Step = { see: '[role="menu"]' }

export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** A name that starts with these words (a row's title before its details, an entry before its count). */
export const starts = (s: string) => new RegExp(`^${esc(s)}(\\s|,|$)`)

/**
 * The unlocked app has drawn: the list's heading ("All items" beside the sidebar, "Items" where the head is the
 * switcher). On a short screen (844 × 390) the head draws its small form, whose heading holds the switcher
 * button, so the heading reads "Items, Switch vault" there. The same wait on the desktop and in the web vault.
 */
export const VAULT_OPEN: Step = { wait: /^(All items|Items)(, Switch vault)?$/, role: "heading" }

const SIDEBAR = 'nav[aria-label="Sidebar"]'
const SECTIONS = 'nav[aria-label="Settings sections"]'
const LAYER = '[role="dialog"]'

/** Which shell is drawn: the whole sidebar, its rail, or the phone's rows. */
type Shell = "sidebar" | "rail" | "phone"
function shell(): Shell {
  const nav = document.querySelector<HTMLElement>(`${SIDEBAR}[data-slot="app-frame-sidebar"]`)
  if (!nav) return "phone"
  return nav.dataset.state === "rail" ? "rail" : "sidebar"
}

/** A step for each shell, picked when it runs. */
export const by = (paths: Record<Shell, Step[]>): Step => ({ run: () => runSteps(paths[shell()]) })

/** Steps for the whole desktop shell only (the sidebar beside list and detail); nothing at a rail or on a phone. */
export const onDesktop = (steps: Step[]): Step => by({ sidebar: steps, rail: [], phone: [] })

/**
 * The app's three sections stay in view in the whole sidebar (brief X1, 3.2): Health's row ends above the
 * pinned footer, with the trees closed, at the window the state is taken in. A sidebar that pushes it under
 * the footer stops the state, so `pnpm shots --strict` fails on it.
 */
export const sectionsInView: Step = onDesktop([
  {
    run: async () => {
      const side = document.querySelector<HTMLElement>(`${SIDEBAR}[data-slot="app-frame-sidebar"]`)
      const health = Array.from(side?.querySelectorAll<HTMLElement>('[data-slot="nav-item-main"]') ?? []).find((el) => /^Health(,|$)/.test(el.getAttribute("aria-label") ?? ""))
      const footer = side?.querySelector<HTMLElement>('[data-slot="app-frame-sidebar-footer"]')
      if (!health || !footer) throw new Error("no Health row or sidebar footer")
      if (health.getBoundingClientRect().bottom > footer.getBoundingClientRect().top) throw new Error("Health is under the sidebar's footer")
    },
  },
])

/**
 * The picture as a person with a pointer sees it after a click: the selected row in view, no focus ring.
 * The driver's clicks are synthetic, so the browser draws the ring a keyboard would get.
 */
export const asClicked: Step = {
  run: async () => {
    document.querySelector<HTMLElement>('main [data-slot="list-row"][data-selected]')?.scrollIntoView({ block: "center" })
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur()
    await new Promise((r) => requestAnimationFrame(() => r(null)))
  },
}

/** One of the three sections: a sidebar row, a rail item, or a tab. */
const section = (label: string): Step =>
  by({
    sidebar: [{ click: starts(label), within: SIDEBAR }],
    rail: [{ click: starts(label), within: SIDEBAR }],
    phone: [{ click: starts(label), role: "tab" }],
  })

/** The Items list across all vaults: where the page head and the chips are. */
const items: Step = by({ sidebar: [{ click: starts("All items"), within: SIDEBAR }], rail: [{ click: starts("Items"), within: SIDEBAR }], phone: [{ click: starts("Items"), role: "tab" }] })

/** A view the sidebar's ITEMS group always lists: its row, or its chip (under MORE while it holds nothing). */
const mainView = (label: string): Step[] => [
  by({
    sidebar: [{ click: starts(label), within: SIDEBAR }],
    rail: [items, chipOrMore(label)],
    phone: [items, chipOrMore(label)],
  }),
]
function chipOrMore(label: string): Step {
  return {
    run: async () => {
      // The chip is drawn once the rows have loaded, and only for a view that holds something.
      await runSteps([{ see: '[role="radiogroup"][aria-label="Show"] [role="radio"]' }, { pause: 150 }])
      const chip = Array.from(document.querySelectorAll('[role="radiogroup"][aria-label="Show"] [role="radio"]')).some((el) => starts(label).test((el.textContent ?? "").trim()))
      await runSteps(chip ? [{ click: starts(label), role: "radio" }] : [{ click: "More kinds and lists" }, { click: starts(label), within: `${LAYER}, [role="menu"]` }])
    },
  }
}

/** The sidebar's last kinds row: "13 more kinds", closed until pressed. */
const MORE = /^More$|more kinds?$/

/** A view under More: open More in the sidebar, or the MORE chip's list. */
const moreView = (label: string): Step[] => [
  by({
    sidebar: [
      {
        run: async () => {
          // More is drawn once the rows have loaded: wait for it, so a slow load never skips the click.
          const find = () => Array.from(document.querySelectorAll<HTMLElement>(`${SIDEBAR} [aria-expanded]`)).find((el) => MORE.test(el.getAttribute("aria-label") ?? ""))
          const start = performance.now()
          while (!find() && performance.now() - start < 6000) await new Promise((r) => setTimeout(r, 50))
          if (find()?.getAttribute("aria-expanded") === "false") await runSteps([{ click: MORE, within: SIDEBAR }])
        },
      },
      { click: starts(label), within: SIDEBAR },
    ],
    rail: [items, { click: "More kinds and lists" }, { click: starts(label), within: '[role="menu"]' }],
    phone: [items, { click: "More kinds and lists" }, { click: starts(label), within: LAYER }],
  }),
]

/** Opens what the page head switches (the vaults, Tags, Sharing) where the sidebar's groups don't show. */
const switcher: Step[] = [items, { click: /Switch vault$/ }, { see: LAYER }]

/**
 * A row of the vaults tree, by the names on the way to it: in the sidebar, or in the switcher's sheet or
 * popover. There a chosen row closes the layer, so a vault on the way to its folder is opened with its
 * own "Expand" button; Tags only opens.
 */
const tree = (...labels: string[]): Step[] => {
  const inLayer = labels.map((l, i): Step => ({ click: i < labels.length - 1 && l !== "Tags" ? `Expand ${l}` : starts(l), within: `${LAYER} [role="list"][aria-label="Vaults"]` }))
  return [
    by({
      sidebar: labels.map((l) => ({ click: starts(l), within: SIDEBAR })),
      rail: [...switcher, ...inLayer],
      phone: [...switcher, ...inLayer],
    }),
  ]
}

/** Settings: the pinned row, the rail's item, or the phone's profile button. */
const settings: Step = by({
  sidebar: [{ click: starts("Settings"), within: SIDEBAR }],
  rail: [{ click: starts("Settings"), within: SIDEBAR }],
  phone: [{ click: starts("Settings"), role: "button" }],
})

/** A Settings section, by the name its row carries. */
const settingsSection = (label: string | RegExp): Step[] => [settings, { see: SECTIONS }, { click: typeof label === "string" ? starts(label) : label, within: SECTIONS }]

/** The device's own section: the first one beside the list; the rows above the list where a section is pushed. */
const thisDevice: Step[] = [
  settings,
  { see: SECTIONS },
  {
    run: async () => {
      const row = Array.from(document.querySelectorAll<HTMLElement>(`${SECTIONS} [aria-label]`)).find((el) => /^This (Mac|PC|browser)$/.test(el.getAttribute("aria-label") ?? ""))
      if (row) await runSteps([{ click: /^This (Mac|PC|browser)$/, within: SECTIONS }])
    },
  },
]

/** A Health list: Health, then its row. */
const healthList = (label: string): Step[] => [section("Health"), { click: starts(label), role: "listitem" }]

/** A Sharing tab. */
const sharing = (tab?: string): Step[] => [
  by({ sidebar: [{ click: starts("Sharing"), within: SIDEBAR }], rail: [...switcher, { click: starts("Sharing"), within: LAYER }], phone: [...switcher, { click: starts("Sharing"), within: LAYER }] }),
  // A tab's name carries its count ("Links, 2", Lockdown 30): matched by its start.
  ...(tab ? [{ click: starts(tab), role: "tab" } as Step] : []),
]

/**
 * Every place a state goes to, by an id that outlives its label.
 */
const PLACES = {
  all: [items],
  favourites: mainView("Favorites"),
  logins: mainView("Logins"),
  passkeys: mainView("Passkeys"),
  cards: mainView("Cards"),
  notes: mainView("Notes"),
  codes: [section("Codes")],
  "wi-fi": moreView("Wi-Fi"),
  contacts: moreView("Contacts"),
  archived: moreView("Archived"),
  deleted: moreView("Recently deleted"),
  expiring: healthList("Expiring"),
  attention: healthList("Needs attention"),
  security: [section("Health")],
  health: [section("Health")],
  search: [by({ sidebar: [{ click: starts("Search"), within: SIDEBAR }], rail: [{ click: starts("Search"), within: SIDEBAR }], phone: [{ click: "Search", role: "button" }] })],
  sharing: sharing(),
  "sharing-people": sharing("People"),
  "sharing-vaults": sharing("Vaults"),
  "sharing-links": sharing("Links"),
  "sharing-emergency": sharing("Emergency"),
  links: sharing("Links"),
  people: sharing("People"),
  settings: [settings],
  "settings-this-device": thisDevice,
  "settings-browsers": settingsSection("Browsers"),
  "settings-quick-access": settingsSection("Quick access"),
  "settings-appearance": settingsSection("Appearance"),
  devices: settingsSection("Devices"),
  recovery: settingsSection("Recovery"),
  status: settingsSection("Status"),
  "settings-server": settingsSection("Server"),
  "settings-import-export": settingsSection("Import and export"),
  "settings-backups": settingsSection("Backups"),
  "settings-aliases": settingsSection("Email aliases"),
  "settings-codes": settingsSection("Codes"),
  "settings-security-checks": settingsSection("Security checks"),
  "settings-about": settingsSection("About"),
  "vault-family": tree("Family"),
  "folder-finance": tree("Personal", "Finance"),
  "tag-travel": tree("Tags", "travel"),
} as const satisfies Record<string, Step[]>
export type PlaceId = keyof typeof PLACES

/** Goes to a place, by the path the shell that is drawn offers: on the desktop and in the web vault, at every width. */
export const go = (place: PlaceId): Step[] => [...PLACES[place]]

/** Opens the vaults' switcher where the page head is one (the phone's sheet, the popover at medium width). At the expanded width the tree is in the sidebar and this does nothing. */
export const openSwitcher = (): Step[] => [by({ sidebar: [], rail: switcher, phone: switcher })]

/** Opens the list behind the MORE chip (the phone's sheet). At the expanded width it opens More in the sidebar. */
export const openMore = (): Step[] => [
  by({
    sidebar: [{ click: MORE, within: SIDEBAR }],
    rail: [items, { click: "More kinds and lists" }, MENU],
    phone: [items, { click: "More kinds and lists" }, { see: LAYER }],
  }),
]

/** Cmd-Shift-L as the page hears it. */
const LOCK_KEY: Step = { run: () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "L", code: "KeyL", metaKey: true, shiftKey: true, bubbles: true, cancelable: true })) }

/** Locks the vault from the shell: its key on a desktop (no button, D1054), in Settings' top bar on a phone. */
export const lock = (): Step[] => [
  by({
    sidebar: [LOCK_KEY],
    rail: [LOCK_KEY],
    phone: [settings, { click: "Lock", role: "button" }],
  }),
]

/** Opens the keys list with `?` (brief X6), from the page, not a field. Desktop widths: a phone has no keys. */
export const openKeys = (): Step[] => [{ run: () => (document.activeElement as HTMLElement | null)?.blur() }, { key: "?" }, { wait: "Keyboard shortcuts", role: "dialog" }]

/** Answers the gate a protected action raises, with the password it asks for. */
export const answerGate = (password: string): Step[] => [{ fill: /password/i, value: password }, { click: /^(Confirm|Continue|Unlock)$/ }]

/**
 * Presses "Check again" in the place's head (brief 3.3): the plain path to a sync. On a short screen
 * (844 × 390) the head draws its small form, which holds no actions (a unicron gap, doc 67 §8), so
 * there is nothing to press and the step does nothing.
 */
export const checkAgain = (): Step[] => [
  {
    run: async () => {
      await runSteps([{ pause: 300 }])
      const button = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => b.getAttribute("aria-label") === "Check again" && b.offsetParent !== null)
      if (button) await runSteps([{ click: "Check again", role: "button" }])
    },
  },
]

/** Scrolls the content column that shows, as a finger would, so the phone's chrome minimizes (States / 02). */
export const scrollContent = (px: number): Step[] => [
  { see: "[data-column][data-shown]" },
  {
    run: async () => {
      const column = document.querySelector<HTMLElement>("[data-column][data-shown]")
      if (!column) return
      column.scrollTop = px
      column.dispatchEvent(new Event("scroll"))
      await new Promise((r) => setTimeout(r, 400))
    },
  },
]

/** The needs-you, drawn: the block on a desktop, the strip on a phone (brief X3, doc 68). */
export const NEEDS_YOU: Step = { see: "[data-needs-you-row]" }

/**
 * Opens a layer over the page, the way each shell has one at hand: the keys list (a dialog) on a desktop,
 * Switch vault (a sheet) on a phone.
 */
export const openLayer = (): Step[] => [by({ sidebar: openKeys(), rail: openKeys(), phone: switcher })]
