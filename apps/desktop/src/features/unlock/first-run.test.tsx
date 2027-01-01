import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { ClientProvider, type Client } from "@/core/client"
import type { Probe } from "@/core/types"
import { PaperClientProvider, type PaperClient } from "@/features/paper/paper-client"
import { KIT_PAGE, fakeFirstRun, opened, readyServer } from "@/test/fake-first-run"

import { setDemoEntry } from "./demo-entry"
import { FirstRunClientProvider, type FirstRunClient } from "./first-run-client"
import { UnlockScreen } from "./unlock-screen"

const NOTHING: Probe = {
  root: "/tmp/snds/identity",
  data: "/tmp/snds/lockdown",
  identity_present: false,
  device_key_present: false,
  account_present: false,
  device_name: "Lockdown on test",
}

function fakeClient(overrides: Partial<Client>): Client {
  const refuse = () => Promise.reject({ code: "refused", message: "not in this test" })
  const base = new Proxy({} as Client, { get: () => refuse })
  return Object.assign(
    Object.create(base),
    {
      probe: () => Promise.resolve(NOTHING),
      passwordStrength: (candidate: number[]) => Promise.resolve(candidate.length > 12 ? 4 : 1),
      status: () => Promise.resolve(opened),
      importFormats: () =>
        Promise.resolve([
          { id: "1pux", name: "1Password (.1pux)", how: "In 1Password: File, Export, and pick the 1PUX format.", may_need_password: false },
          { id: "otpauth", name: "A list of otpauth:// links", how: "One per line.", may_need_password: false },
        ]),
    },
    overrides,
  )
}

function mount(frc: FirstRunClient, client: Partial<Client> = {}, paper?: PaperClient, onOpened = vi.fn()) {
  render(
    <ClientProvider value={fakeClient(client)}>
      <PaperClientProvider value={paper ?? { print: () => Promise.resolve("done") }}>
        <FirstRunClientProvider value={frc}>
          <UnlockScreen onOpened={onOpened} />
        </FirstRunClientProvider>
      </PaperClientProvider>
    </ClientProvider>,
  )
  return onOpened
}

const PASSWORD = "orbit lantern pickle meadow"

/** The strength rule's word, as the field writes it (a screen reader hears "Strength: Weak"). */
const strengthIs = (word: string) => expect(document.querySelector('[data-slot="secret-field-meter"]')).toHaveTextContent(`Strength: ${word}`)
/** The step bar at the end of the lockup's row (the First run board). */
const part = () => document.querySelector('[data-slot="closed-head"] [role="img"]')?.getAttribute("aria-label") ?? ""
/** One primary per step (rules §12): every solid Button on screen, the dialogs' left out. */
const primaries = () => [...document.querySelectorAll('main [data-slot="button"][data-variant="default"]')]

describe("the first run (brief F2, doc 39 §1.9)", () => {
  it("walks Welcome, the master password, the kit, passwords and the proof, and needs no server", async () => {
    const create = vi.fn(() => Promise.resolve({ lines: ["Your vault is ready."], page: new TextEncoder().encode(KIT_PAGE) }))
    const stage = vi.fn(() => Promise.resolve())
    const saveKitPdf = vi.fn(() => Promise.resolve("saved" as const))
    const frc = fakeFirstRun({ create, stage })
    const onOpened = mount(frc, {}, { print: () => Promise.resolve("done"), saveKitPdf })
    const user = userEvent.setup()
    const noServerWords = () => expect(document.body.textContent ?? "").not.toMatch(/server|sync/i)

    // Welcome: no step bar, one primary.
    expect(await screen.findByRole("heading", { level: 1, name: "Every way you sign in. Locked down, even from us." })).toBeInTheDocument()
    expect(screen.getByText("Lockdown keeps your passwords, passkeys and one-time codes in one vault on this computer.", { exact: false })).toBeInTheDocument()
    expect(part()).toBe("")
    expect(primaries()).toHaveLength(1)
    noServerWords()
    await user.click(screen.getByRole("button", { name: "New vault" }))

    // Your name and master password: the expectations, plainly.
    expect(await screen.findByRole("heading", { level: 1, name: "Make your vault" })).toBeInTheDocument()
    expect(part()).toBe("Part 1 of 3")
    expect(screen.getByText(/Your name and one master password are all it takes/)).toBeInTheDocument()
    expect(screen.getByText("Three or four unrelated words work well.")).toBeInTheDocument()
    expect(screen.getByText(/only your recovery kit gets you back in/)).toBeInTheDocument()
    expect(primaries()).toHaveLength(1)
    // The vault is kept here unless the person says otherwise; the aside is the one place a server is named.
    expect(screen.getByRole("radio", { name: /^On this computer/ })).toBeChecked()
    expect(document.querySelector('[data-slot="closed-card"]')?.textContent ?? "").not.toMatch(/server|sync/i)
    await user.click(screen.getByRole("button", { name: "Learn more" }))
    const learn = await screen.findByRole("dialog")
    expect(learn).toHaveTextContent("Your master password")
    expect(learn).toHaveTextContent("nobody, Lockdown included, can tell you what it was or reset it")
    await user.click(within(learn).getByRole("button", { name: "Got it" }))

    // Checked before anything is made.
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByText("Type a name. It's what the lock screen shows.")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), "short")
    await waitFor(() => strengthIs("Weak"))
    await user.type(screen.getByLabelText("Type it again"), "short")
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByText(/needs to be at least fair/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText("Master password"))
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await waitFor(() => strengthIs("Strong"))
    await user.clear(screen.getByLabelText("Type it again"))
    await user.type(screen.getByLabelText("Type it again"), "orbit lantern")
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByText("The two passwords don't match yet.")).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText("Type it again"), " pickle meadow")
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    await waitFor(() => expect(create).toHaveBeenCalledWith("Sean", PASSWORD))

    // The kit: saved, and Continue only once the person says so, with the reason in words.
    expect(await screen.findByRole("heading", { level: 1, name: "Save your recovery kit" })).toBeInTheDocument()
    expect(part()).toBe("Part 2 of 3")
    expect(screen.getByRole("heading", { level: 2, name: "Recovery kit for Sean" })).toBeInTheDocument()
    expect(screen.getByText(/such as a drawer at home or with your important papers/)).toBeInTheDocument()
    const kitContinue = screen.getByRole("button", { name: "Continue" })
    expect(kitContinue).toHaveAttribute("aria-disabled", "true")
    expect(kitContinue).toHaveAccessibleDescription("Save, print or write down the kit first.")
    expect(primaries()).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Save as PDF" }))
    expect(saveKitPdf).toHaveBeenCalledWith(["Your vault is ready."], KIT_PAGE)
    expect(await screen.findByText(/A PDF on this computer alone won't help if this computer is lost/)).toBeInTheDocument()
    noServerWords()
    await user.click(kitContinue)
    expect(stage).not.toHaveBeenCalledWith("kit_saved")
    await user.click(screen.getByRole("checkbox", { name: "I saved, printed or wrote down the kit" }))
    await user.click(screen.getByRole("button", { name: "Continue" }))
    expect(stage).toHaveBeenCalledWith("kit_saved")

    // This computer has Touch ID, but it can't open the vault yet: setup doesn't bring it up.
    // Bring your passwords: only importers that exist; Continue waits for something brought in; Not now skips.
    expect(await screen.findByRole("heading", { level: 1, name: "Bring your passwords" })).toBeInTheDocument()
    expect(part()).toBe("Part 3 of 3")
    expect(screen.queryByText(/Touch ID/)).not.toBeInTheDocument()
    expect(await screen.findByRole("button", { name: /^1Password \(\.1pux\)/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Other apps and authenticator files/ })).toBeInTheDocument()
    expect(screen.queryByText("A list of otpauth:// links")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continue" })).toHaveAccessibleDescription("Nothing brought in yet. Pick an app above, or Not now.")
    expect(primaries()).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Not now" }))

    // The proof moment, once (D95), then the vault.
    expect(await screen.findByRole("heading", { level: 1, name: "Locked, even from us" })).toBeInTheDocument()
    expect(screen.getByText("Your master password never leaves this computer.")).toBeInTheDocument()
    expect(part()).toBe("")
    expect(primaries()).toHaveLength(1)
    noServerWords()
    await user.click(screen.getByRole("button", { name: "Open vault" }))
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith(opened))
    expect(stage).toHaveBeenCalledWith("done")
  })

  it("asks about Touch ID once it opens the vault, as a fourth part", async () => {
    const create = vi.fn(() => Promise.resolve({ lines: [], page: new TextEncoder().encode(KIT_PAGE) }))
    const stage = vi.fn(() => Promise.resolve())
    mount(fakeFirstRun({ create, stage, quickUnlock: () => Promise.resolve({ kind: "touch_id", available: true, why: null }) }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    await user.click(await screen.findByRole("checkbox", { name: "I saved, printed or wrote down the kit" }))
    await user.click(screen.getByRole("button", { name: "Continue" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Unlock with Touch ID?" })).toBeInTheDocument()
    expect(part()).toBe("Part 3 of 4")
    expect(screen.getByRole("button", { name: "Use Touch ID" })).toBeEnabled()
    await user.click(screen.getByRole("button", { name: "Not now" }))
    expect(stage).toHaveBeenCalledWith("quick_offered")
    expect(await screen.findByRole("heading", { level: 1, name: "Bring your passwords" })).toBeInTheDocument()
  })

  it("says skip as Not now and next as Continue, and counts three steps where the computer has no quick unlock", async () => {
    const create = vi.fn(() => Promise.resolve({ lines: [], page: new TextEncoder().encode(KIT_PAGE) }))
    mount(fakeFirstRun({ create, quickUnlock: () => Promise.resolve({ kind: "none", available: false, why: null }) }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    expect(part()).toBe("Part 1 of 3")
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Save your recovery kit" })).toBeInTheDocument()
    expect(part()).toBe("Part 2 of 3")
    await user.click(screen.getByRole("checkbox", { name: "I saved, printed or wrote down the kit" }))
    await user.click(screen.getByRole("button", { name: "Continue" }))
    // No quick unlock step: straight to the last one.
    expect(await screen.findByRole("heading", { level: 1, name: "Bring your passwords" })).toBeInTheDocument()
    expect(part()).toBe("Part 3 of 3")
    expect(screen.queryByRole("button", { name: /skip/i })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /next/i })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument()
  })

  it("offers the server it found beside step 1, and connects it at the end only when chosen", async () => {
    const create = vi.fn(() => Promise.resolve({ lines: [], page: new TextEncoder().encode(KIT_PAGE) }))
    const confirm = vi.fn(() => Promise.resolve(readyServer("https://nas.local")))
    const local = { ...opened, account: { server: "", login: "", local: true } } as unknown as typeof opened
    mount(
      fakeFirstRun({
        create,
        confirm,
        candidates: () => Promise.resolve([readyServer("https://nas.local")]),
        quickUnlock: () => Promise.resolve({ kind: "none", available: false, why: null }),
      }),
      { status: () => Promise.resolve(local) },
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    await user.click(await screen.findByRole("radio", { name: /^Server found nearby/ }))
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    await user.click(await screen.findByRole("checkbox", { name: "I saved, printed or wrote down the kit" }))
    await user.click(screen.getByRole("button", { name: "Continue" }))
    await user.click(await screen.findByRole("button", { name: "Not now" }))
    // Its key is asked about before anything is sent there; Not now leaves the vault here.
    expect(await screen.findByRole("heading", { level: 1, name: "Connect your server" })).toBeInTheDocument()
    await user.click(await screen.findByRole("radio", { name: /nas\.local/ }))
    const ask = await screen.findByRole("dialog")
    expect(ask).toHaveTextContent("Use nas.local?")
    expect(confirm).not.toHaveBeenCalled()
    await user.click(within(ask).getByRole("button", { name: "Cancel" }))
    await user.click(screen.getByRole("button", { name: "Not now" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Locked, even from us" })).toBeInTheDocument()
  })

  it("keeps Create my vault's label while it works", async () => {
    let made: (v: { lines: string[]; page: Uint8Array }) => void = () => {}
    const create = vi.fn(() => new Promise<{ lines: string[]; page: Uint8Array }>((r) => (made = r)))
    mount(fakeFirstRun({ create }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    const working = await screen.findByRole("button", { name: "Create my vault" })
    expect(working).toHaveAttribute("aria-busy", "true")
    expect(screen.getByText("This takes a few seconds.")).toBeInTheDocument()
    await act(async () => made({ lines: [], page: new TextEncoder().encode(KIT_PAGE) }))
    expect(await screen.findByRole("heading", { level: 1, name: "Save your recovery kit" })).toBeInTheDocument()
  })

  it("puts the core's floor under the password field", async () => {
    const create = vi.fn(() =>
      Promise.reject({ code: "refused", message: "This password protects everything else, so it needs to be at least fair. Add another word or two." }),
    )
    mount(fakeFirstRun({ create }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByText(/at least fair/)).toBeInTheDocument()
    expect(screen.getByLabelText("Master password")).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("heading", { level: 1, name: "Make your vault" })).toBeInTheDocument()
  })

  it("puts any other failure in a compact critical Banner over the buttons", async () => {
    const create = vi.fn(() => Promise.reject({ code: "io", message: "Lockdown couldn't write to its folder." }))
    mount(fakeFirstRun({ create }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "New vault" }))
    await user.type(screen.getByLabelText("Your name"), "Sean")
    await user.type(screen.getByLabelText("Master password"), PASSWORD)
    await user.type(screen.getByLabelText("Type it again"), PASSWORD)
    await user.click(screen.getByRole("button", { name: "Create my vault" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Lockdown couldn't write to its folder.")
  })

  it("says what discovery found on Welcome, and the demo only while one is installed", async () => {
    mount(fakeFirstRun({ candidates: (network) => Promise.resolve(network ? [readyServer("https://nas.local")] : []) }))
    expect(await screen.findByText("We found a Lockdown server on your network: nas.local")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Explore demo" })).not.toBeInTheDocument()
    const explore = vi.fn()
    act(() => setDemoEntry({ explore, busy: false }))
    await userEvent.setup().click(await screen.findByRole("button", { name: "Explore demo" }))
    expect(explore).toHaveBeenCalled()
    // Opening keeps its label.
    act(() => setDemoEntry({ explore, busy: true }))
    expect(screen.getByRole("button", { name: "Explore demo" })).toHaveAttribute("aria-busy", "true")
    act(() => setDemoEntry(null))
    expect(screen.queryByRole("button", { name: "Explore demo" })).not.toBeInTheDocument()
    expect(primaries()).toHaveLength(1)
  })
})
