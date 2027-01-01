import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PlacesProvider } from "@/app/places"
import { ClientProvider } from "@/core/client"
import type { Status } from "@/core/types"
import { fakeClient } from "@/test/fake-client"

import { AboutSection, UpdatesSection } from "./about-section"
import { UpdateBanner } from "./update-banner"
import { UpdateClientProvider, type UpdateClient, type UpdateStatus } from "./update-client"

const BASE: UpdateStatus = {
  version: "0.1.0-main.20261107093000",
  channel: "main",
  enabled: true,
  off: null,
  auto_check: true,
  state: "idle",
  percent: null,
  offered: null,
  error: null,
  link: null,
  link_why: null,
  asked: false,
}

const NEXT = "0.1.0-main.20261107120000"

/** A client that answers `status` with `first` and lets the test push changes. */
function updateClient(first: UpdateStatus) {
  let handler: ((s: UpdateStatus) => void) | null = null
  const calls: string[] = []
  const client: UpdateClient = {
    status: () => Promise.resolve(first),
    check: () => {
      calls.push("check")
      return Promise.resolve({ ...first, state: "checking", asked: true })
    },
    restart: () => {
      calls.push("restart")
      return Promise.resolve()
    },
    setAuto: (on) => {
      calls.push(`auto ${on}`)
      return Promise.resolve({ ...first, auto_check: on })
    },
    reload: () => {
      calls.push("reload")
      return Promise.resolve()
    },
    onStatus: (h) => {
      handler = h
      return Promise.resolve(() => {
        handler = null
      })
    },
  }
  return { client, calls, push: (s: UpdateStatus) => act(() => handler?.(s)) }
}

function mount(update: UpdateClient | null, opened: string[] = []) {
  return render(
    <ClientProvider value={fakeClient({ openSite: (url) => (opened.push(url), Promise.resolve()) })}>
      <UpdateClientProvider value={update}>
        <UpdatesSection />
      </UpdateClientProvider>
    </ClientProvider>,
  )
}

describe("Settings → Updates", () => {
  it("isn't shown where the host has no updater (the web vault)", () => {
    const { container } = mount(null)
    expect(container).toBeEmptyDOMElement()
  })

  it("shows the version and channel, and the idle line for each switch position", async () => {
    mount(updateClient(BASE).client)
    expect(await screen.findByText("Lockdown 0.1.0-main.20261107093000 · main channel (every merged change)")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Lockdown checks for updates when it opens and every six hours.")
    expect(screen.getByRole("switch", { name: "Check for updates automatically" })).toBeChecked()
    expect(screen.getByRole("switch")).toHaveAccessibleDescription("When the app opens, and every six hours.")
  })

  it("says automatic checks are off, and the switch turns them back on", async () => {
    const u = updateClient({ ...BASE, auto_check: false })
    mount(u.client)
    expect(await screen.findByRole("status")).toHaveTextContent("Automatic checks are off. Check whenever you like.")
    await userEvent.click(screen.getByRole("switch", { name: "Check for updates automatically" }))
    expect(u.calls).toEqual(["auto true"])
  })

  it("checks when asked, and walks through checking, downloading, ready", async () => {
    const u = updateClient(BASE)
    mount(u.client)
    await userEvent.click(await screen.findByRole("button", { name: "Check for updates" }))
    expect(u.calls).toEqual(["check"])
    u.push({ ...BASE, state: "checking", asked: true })
    expect(screen.getByRole("status")).toHaveTextContent("Checking for updates…")
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled()
    u.push({ ...BASE, state: "downloading", offered: NEXT, percent: 42 })
    expect(screen.getByRole("status")).toHaveTextContent(`Downloading version ${NEXT}… 42%`)
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled()
    u.push({ ...BASE, state: "ready", offered: NEXT })
    expect(screen.getByRole("status")).toHaveTextContent(`Version ${NEXT} is ready. Restart to update, or it installs when you quit.`)
    expect(screen.getByText("Restarting locks Lockdown. Unlock it with your master password as usual.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Restart to update" }))
    expect(u.calls).toEqual(["check", "restart"])
  })

  it("reloads the app when asked, and leaves it to Restart to update once an update is ready", async () => {
    const u = updateClient(BASE)
    mount(u.client)
    await userEvent.click(await screen.findByRole("button", { name: "Reload app" }))
    expect(u.calls).toEqual(["reload"])
    u.push({ ...BASE, state: "ready", offered: NEXT })
    expect(screen.queryByRole("button", { name: "Reload app" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restart to update" })).toBeInTheDocument()
  })

  it("says what went wrong with a click, as an alert", async () => {
    const u = updateClient(BASE)
    u.client.reload = () => Promise.reject(new Error("The vault couldn't lock."))
    mount(u.client)
    await userEvent.click(await screen.findByRole("button", { name: "Reload app" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The vault couldn't lock.")
  })

  it("says when it is up to date", async () => {
    mount(updateClient({ ...BASE, state: "up_to_date" }).client)
    expect(await screen.findByRole("status")).toHaveTextContent("Lockdown is up to date.")
    expect(screen.queryByRole("button", { name: "Restart to update" })).not.toBeInTheDocument()
  })

  it("says what went wrong, in the shell's words", async () => {
    mount(updateClient({ ...BASE, state: "failed", error: "The update was refused: its signature didn't match Lockdown's key." }).client)
    expect(await screen.findByRole("status")).toHaveTextContent("The update was refused: its signature didn't match Lockdown's key.")
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled()
  })

  it("points to the newer build where this copy can't replace itself", async () => {
    const opened: string[] = []
    const link = "https://github.com/snds/lockdown/releases/tag/main-build"
    mount(
      updateClient({ ...BASE, state: "available", offered: NEXT, link, link_why: "Lockdown can't update itself when installed from a Linux package." }).client,
      opened,
    )
    expect(await screen.findByRole("status")).toHaveTextContent(`Version ${NEXT} is out. Lockdown can't update itself when installed from a Linux package.`)
    // A link drawn as a button; the shell opens it, since the web view won't.
    await userEvent.click(screen.getByRole("link", { name: "Get it from GitHub" }))
    expect(opened).toEqual([link])
  })

  it("says in one line when the build has updates off, and offers nothing to press", async () => {
    const off = "Updates are off in this build: it was made without the update key."
    mount(updateClient({ ...BASE, enabled: false, off }).client)
    expect(await screen.findByRole("status")).toHaveTextContent(off)
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })
})

describe("Settings → About", () => {
  it("names the version and the server, and Server's row opens Settings → Server (cross-app decisions §3)", async () => {
    const went: string[] = []
    const status = { account: { server: "https://vault.rivera.example", local: false } } as unknown as Status
    render(
      <ClientProvider value={fakeClient({})}>
        <PlacesProvider value={{ nav: { area: "settings", view: "all", section: "about" }, surface: "desktop", go: (id) => went.push(id), navigate: () => {} }}>
          <UpdateClientProvider value={updateClient(BASE).client}>
            <AboutSection status={status} />
          </UpdateClientProvider>
        </PlacesProvider>
      </ClientProvider>,
    )
    expect(await screen.findByRole("group", { name: "Version" })).toHaveTextContent(BASE.version)
    expect(screen.getByRole("group", { name: "Server" })).toHaveTextContent("vault.rivera.example")
    await userEvent.click(screen.getByRole("button", { name: "Open" }))
    expect(went).toEqual(["settings-server"])
  })

  it("has no Server row for a vault kept on this computer", async () => {
    const status = { account: { server: "local", local: true } } as unknown as Status
    render(
      <ClientProvider value={fakeClient({})}>
        <UpdateClientProvider value={updateClient(BASE).client}>
          <AboutSection status={status} />
        </UpdateClientProvider>
      </ClientProvider>,
    )
    expect(await screen.findByRole("group", { name: "Version" })).toBeInTheDocument()
    expect(screen.queryByRole("group", { name: "Server" })).not.toBeInTheDocument()
  })
})

describe("the update banner at the top of Settings (D1062)", () => {
  function banner(first: UpdateStatus, opened: string[] = []) {
    const u = updateClient(first)
    const view = render(
      <ClientProvider value={fakeClient({ openSite: (url) => (opened.push(url), Promise.resolve()) })}>
        <UpdateClientProvider value={u.client}>
          <UpdateBanner />
        </UpdateClientProvider>
      </ClientProvider>,
    )
    return { ...u, ...view }
  }

  it("restarts into a ready update, and says so when the restart fails", async () => {
    const u = banner({ ...BASE, state: "ready", offered: NEXT })
    expect(await screen.findByRole("region", { name: "Update" })).toHaveTextContent("A new version is readyRestarting locks Lockdown. If you wait, it updates when you quit.")
    await userEvent.click(screen.getByRole("button", { name: "Restart to update" }))
    expect(u.calls).toEqual(["restart"])
    u.client.restart = () => Promise.reject(new Error("The vault couldn't lock."))
    await userEvent.click(screen.getByRole("button", { name: "Restart to update" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The vault couldn't lock.")
  })

  it("opens the release page where this copy can't update itself", async () => {
    const opened: string[] = []
    const link = "https://github.com/snds/lockdown/releases/tag/main-build"
    banner({ ...BASE, state: "available", offered: "0.2.0", link }, opened)
    expect(await screen.findByText("Version 0.2.0 is out")).toBeInTheDocument()
    expect(screen.getByText("This install needs a password or your package manager to update.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Get it from GitHub" }))
    expect(opened).toEqual([link])
  })

  it("draws nothing otherwise", async () => {
    const u = banner({ ...BASE, state: "downloading", offered: NEXT, percent: 4 })
    await act(async () => {})
    expect(u.container).toBeEmptyDOMElement()
  })
})
