import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PlacesProvider } from "@/app/places"
import { SettingsProvider } from "@/app/settings"
import { ClientProvider } from "@/core/client"
import type { Status } from "@/core/types"
import { fakeClient } from "@/test/fake-client"

import { THEME_KEY, followColorScheme } from "../theme"
import { WebSettingsView } from "./web-settings-view"

/*
 * Settings → Appearance → Theme in the web vault
 * (docs/plan/62-unicron-1-0.md §3): the same row as the desktop's, over
 * src/theme.ts, which keeps the choice in this browser.
 */

const STATUS = { account: null, devices: 1, devices_revoked: 0 } as unknown as Status

function browserPrefers(scheme: "light" | "dark") {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("dark") ? scheme === "dark" : scheme === "light",
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
}

function mount(section: "appearance" | "general" | "lock" | "import-export" | "backups" = "appearance", onSignOut: () => void = () => {}, client = fakeClient({})) {
  return render(
    <ClientProvider value={client}>
      <SettingsProvider>
        {/* Appearance is one of Settings' sections now (doc 64): the test opens on it. */}
        <PlacesProvider value={{ nav: { area: "settings", view: "all", section }, surface: "web", go: () => {}, navigate: () => {} }}>
          <WebSettingsView status={STATUS} onChanged={() => {}} onNotice={() => {}} server="https://vault.example" login="sam" onLock={() => {}} onSignOut={onSignOut} />
        </PlacesProvider>
      </SettingsProvider>
    </ClientProvider>,
  )
}

describe("the web vault's Theme row", () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.classList.remove("dark")
    browserPrefers("light")
    followColorScheme()
  })

  it("shows System, Light and Dark, with System on until the person chooses", async () => {
    mount()
    const row = await screen.findByRole("group", { name: "Theme" })
    const chips = within(row).getAllByRole("radio")
    expect(chips.map((c) => c.textContent)).toEqual(["System", "Light", "Dark"])
    expect(within(row).getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true")
    expect(document.documentElement).not.toHaveClass("dark")
  })

  it("a chip changes the whole page at once and keeps the choice in this browser, with nothing to save", async () => {
    mount()
    const user = userEvent.setup()
    await user.click(await screen.findByRole("radio", { name: "Dark" }))
    await waitFor(() => expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true"))
    expect(document.documentElement).toHaveClass("dark")
    expect(window.localStorage.getItem(THEME_KEY)).toBe("graphite")
    // No toast and no error line: the choice is not a setting of the vault, so nothing was sent to be saved.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    await user.click(screen.getByRole("radio", { name: "System" }))
    await waitFor(() => expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true"))
    expect(document.documentElement).not.toHaveClass("dark")
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
  })
})

describe("the web vault's Lock and unlock, and General (brief T1, D1062)", () => {
  beforeEach(() => browserPrefers("light"))

  it("offers Auto-lock without Never, the tab's out-of-view lock, Clipboard and Reveal", async () => {
    mount("lock")
    const user = userEvent.setup()
    const autoLock = await screen.findByRole("group", { name: "Auto-lock" })
    await user.click(within(autoLock).getByRole("button", { name: /Change/ }))
    const items = within(await screen.findByRole("menu")).getAllByRole("menuitemradio")
    expect(items.map((i) => i.textContent)).not.toContain("Never")
    await user.keyboard("{Escape}")
    expect(screen.getByRole("switch", { name: "Lock when this tab is out of view" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Clipboard" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Hold to reveal" })).toBeInTheDocument()
    // Desktop-only rows are not drawn in a browser.
    expect(screen.queryByRole("group", { name: "Approvals" })).not.toBeInTheDocument()
  })

  it("General says who is signed in, what the page can be trusted for, and signs out", async () => {
    let out = 0
    mount("general", () => (out += 1))
    const user = userEvent.setup()
    expect(await screen.findByRole("group", { name: "Signed in as" })).toHaveTextContent("sam")
    // No name to keep in a browser.
    expect(screen.queryByRole("group", { name: "Your name" })).not.toBeInTheDocument()
    expect(screen.getByText(/as trustworthy as the server that sends it/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Sign out of this tab" }))
    expect(out).toBe(1)
  })
})

describe("the web vault draws no import, export or backups (brief W1, T7, T8)", () => {
  beforeEach(() => browserPrefers("light"))

  it.each(["import-export", "backups"] as const)("lists neither section, and a link to %s draws nothing of it and asks the client nothing", async (section) => {
    const backupStatus = vi.fn(() => Promise.reject(new Error("refused in the web vault")))
    const importFormats = vi.fn(() => Promise.reject(new Error("refused in the web vault")))
    const exportPreview = vi.fn(() => Promise.reject(new Error("refused in the web vault")))
    mount(section, () => {}, fakeClient({ backupStatus, importFormats, exportPreview }))
    // The web's own sections are there.
    expect((await screen.findAllByText("Appearance")).length).toBeGreaterThan(0)
    expect(screen.queryByText("Import and export")).not.toBeInTheDocument()
    expect(screen.queryByText("Backups")).not.toBeInTheDocument()
    for (const name of [/^Import…/, /^Export…/, /Turn on backups/, /Back up now/, /Restore…/]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument()
    expect(backupStatus).not.toHaveBeenCalled()
    expect(importFormats).not.toHaveBeenCalled()
    expect(exportPreview).not.toHaveBeenCalled()
  })
})
