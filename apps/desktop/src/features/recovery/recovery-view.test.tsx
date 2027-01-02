import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"

import { ClientProvider, type Client } from "@/core/client"
import type { BackupStatus, Status } from "@/core/types"
import { BridgesProvider, type BridgesClient } from "@/features/bridges/bridges-client"
import { fakeBridges } from "@/features/bridges/fake-bridges"
import { DepthClientProvider, type DepthClient, type RemindersView } from "@/features/depth/depth-client"
import * as frames from "@/features/scan/frames"
import { ScanClientProvider, noScanClient } from "@/features/scan/scan-client"
import { SharingClientProvider, type EmergencyView, type SharingClient, type SharingOverview } from "@/features/sharing/sharing-client"
import { malformedLists } from "@/test/a11y"
import { fakeClient } from "@/test/fake-client"
import { fakeDepth } from "@/test/fake-depth"

import { RecoveryView } from "./recovery-view"

const ACCOUNT = { login: "sam@example.test" } as unknown as Status["account"]
const status = (recovery: string, account: Status["account"] = null) => ({ recovery, account }) as unknown as Status

// 2026-10-01, noon UTC.
const DRILLED_AT = Date.UTC(2026, 9, 1, 12) / 1000
const REMINDERS: RemindersView = {
  password: { applies: true, due: false, last_at: 1, every_days: 14, next_at: 2 },
  drill: { kit: "drilled", last_drilled_at: DRILLED_AT, next_at: 2, due: false, kit_test_pending: false },
}
const CHECKS = [
  { what: "kit", ok: true, words: "Your kit passed its last test 45 days ago." },
  { what: "secret-key", ok: true, words: "This device keeps your Secret Key." },
  { what: "contact", ok: true, words: "No emergency contact." },
  { what: "crown-jewels", ok: false, words: "2 protected items are left out of backups." },
]
const PAGE = new TextEncoder().encode("Secret Key: A1-7GH2K-M9PQR\nRecovery code: QRST-2345-VWXY\n")

function mount(ui: ReactNode, client: Partial<Client> = {}, depth: Partial<DepthClient> = {}) {
  return render(
    <ClientProvider value={fakeClient(client)}>
      <DepthClientProvider value={fakeDepth({ reminders: () => Promise.resolve(REMINDERS), drillChecks: () => Promise.resolve(CHECKS), ...depth })}>{ui}</DepthClientProvider>
    </ClientProvider>,
  )
}

const SHEET = { made_at: 1, title: "If something happens to Sam", intro: "It holds no password or key.", sections: [{ heading: "Your account", lines: ["sam@example.test"] }], blanks: ["Where I keep my recovery kit:"] }
const backups = (over: Partial<BackupStatus> = {}) => ({ enabled: true, include_crown_jewels: true, crown_jewels_left_out: 0, ...over }) as unknown as BackupStatus
const open = (name: string | RegExp) => userEvent.setup().click(screen.getByRole("button", { name }))

describe("Settings → Recovery (D1071)", () => {
  it("says green only for a check that passed: none, not checked, verified, or time to check again", async () => {
    const { unmount } = mount(<RecoveryView status={status("none")} onChanged={() => {}} onNotice={() => {}} />)
    expect(screen.getByText("You have no recovery kit")).toBeInTheDocument()
    expect(screen.queryByText("Make a new kit")).toBeNull()
    unmount()
    const second = mount(<RecoveryView status={status("created")} onChanged={() => {}} onNotice={() => {}} />)
    expect(screen.getByText("Check that it works before you need it")).toBeInTheDocument()
    expect(screen.queryByText(/Verified/)).toBeNull()
    second.unmount()
    const third = mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />)
    expect(await screen.findByText(/^Verified Oct 1(, 2026)?$/)).toBeInTheDocument()
    expect(screen.getByText("Your kit opens this vault")).toBeInTheDocument()
    third.unmount()
    mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />, {}, { reminders: () => Promise.resolve({ ...REMINDERS, drill: { ...REMINDERS.drill, due: true } }) })
    expect(await screen.findByText(/^Last checked Oct 1(, 2026)?\. Time to check it again$/)).toBeInTheDocument()
    expect(screen.queryByText(/Verified/)).toBeNull()
  })

  it("lists only what is worth fixing, and nothing when all is well", async () => {
    const { container, unmount } = mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />, { backupStatus: () => Promise.resolve(backups({ include_crown_jewels: false, crown_jewels_left_out: 2 })) }, {
      drillChecks: () => Promise.resolve([{ what: "kit", ok: true, words: "fine" }, { what: "secret-key", ok: false, words: "not kept" }]),
    })
    const fixes = await screen.findByRole("region", { name: "Worth fixing" })
    expect(await within(fixes).findByText("2 protected items aren't in your backups")).toBeInTheDocument()
    expect(within(fixes).getByText("Include them so a backup can bring them back")).toBeInTheDocument()
    expect(await within(fixes).findByText("This device doesn't keep your Secret Key")).toBeInTheDocument()
    expect(within(fixes).queryByText("fine")).toBeNull()
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull()
    expect(malformedLists(container)).toEqual([])
    unmount()
    mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />, { backupStatus: () => Promise.resolve(backups()) })
    await screen.findByText(/^Verified/)
    expect(screen.queryByRole("region", { name: "Worth fixing" })).toBeNull()
  })

  it("says when the checks couldn't be read, and tries again", async () => {
    const drillChecks = vi.fn<DepthClient["drillChecks"]>().mockRejectedValueOnce({ code: "refused", message: "The vault is locked." }).mockResolvedValue([])
    mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />, {}, { drillChecks })
    expect(await screen.findByText("The vault is locked.")).toBeInTheDocument()
    await open("Try again")
    await waitFor(() => expect(screen.queryByText("The vault is locked.")).toBeNull())
  })

  it("names who can ask for your vaults, and leaves out who can't any more", async () => {
    const grant = (over: Partial<EmergencyView>): EmergencyView => ({ grant_id: "g1", mine: true, other: "alex@rivera.example", state: "accepted", wait_days: 7, vaults: ["a", "b"], release_at: null, history: [], ...over })
    const overview = () => Promise.resolve({ emergency: [grant({}), grant({ grant_id: "g2", other: "old@rivera.example", state: "revoked" }), grant({ grant_id: "g3", other: "jordan@example.test", mine: false })] } as unknown as SharingOverview)
    mount(
      <SharingClientProvider value={{ overview } as unknown as SharingClient}>
        <RecoveryView status={status("drilled", ACCOUNT)} onChanged={() => {}} onNotice={() => {}} />
      </SharingClientProvider>,
    )
    expect(await screen.findByRole("button", { name: /alex@rivera\.example/ })).toHaveTextContent("Can ask for 2 vaults. You get 7 days to stop it")
    expect(screen.queryByText(/old@rivera|jordan@/)).toBeNull()
    expect(screen.queryByText("Add someone")).toBeNull()
  })

  it("a new kit asks first, and Cancel changes nothing", async () => {
    const kitCreate = vi.fn(() => Promise.resolve({ lines: ["a new kit"], page: PAGE.slice() }))
    const onChanged = vi.fn()
    mount(<RecoveryView status={status("drilled")} onChanged={onChanged} onNotice={() => {}} />, { kitCreate })
    await open("Make new: Make a new kit")
    let question = await screen.findByRole("dialog", { name: "Make a new kit?" })
    expect(question).toHaveTextContent("Your old kit stops working. Shred it.")
    await userEvent.setup().click(within(question).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(kitCreate).not.toHaveBeenCalled()

    await open("Make new: Make a new kit")
    question = await screen.findByRole("dialog", { name: "Make a new kit?" })
    await userEvent.setup().click(within(question).getByRole("button", { name: "Make new kit" }))
    await waitFor(() => expect(kitCreate).toHaveBeenCalledWith({ replace: true, password: undefined }))
    // Then the kit, shown once.
    expect(await screen.findByRole("dialog", { name: "Your recovery kit" })).toHaveTextContent("Shown once.")
    expect(onChanged).toHaveBeenCalled()
  })

  it("with an account, the same dialog takes the master password", async () => {
    const kitCreate = vi.fn(() => Promise.resolve({ lines: [], page: PAGE.slice() }))
    mount(<RecoveryView status={status("created", ACCOUNT)} onChanged={() => {}} onNotice={() => {}} />, { kitCreate })
    await open("Make new: Make a new kit")
    const form = await screen.findByRole("dialog", { name: "Make a new kit?" })
    await userEvent.setup().click(within(form).getByRole("button", { name: "Make new kit" }))
    expect(within(form).getByLabelText("Master password")).toHaveAccessibleDescription("Type your master password.")
    expect(kitCreate).not.toHaveBeenCalled()
    await userEvent.setup().type(within(form).getByLabelText("Master password"), "a long password")
    await userEvent.setup().click(within(form).getByRole("button", { name: "Make new kit" }))
    await waitFor(() => expect(kitCreate).toHaveBeenCalledWith({ replace: true, password: "a long password" }))
    expect(await screen.findByRole("dialog", { name: "Your recovery kit" })).toBeInTheDocument()
  })

  it("the first kit of a vault with no account is made at once", async () => {
    const kitCreate = vi.fn(() => Promise.resolve({ lines: [], page: PAGE.slice() }))
    mount(<RecoveryView status={status("none")} onChanged={() => {}} onNotice={() => {}} />, { kitCreate })
    await open("Make a kit")
    await waitFor(() => expect(kitCreate).toHaveBeenCalledWith({ replace: false }))
    expect(await screen.findByRole("dialog", { name: "Your recovery kit" })).toBeInTheDocument()
  })

  it("shows the emergency sheet, and a refusal in its row", async () => {
    const emergencySheet = vi.fn<BridgesClient["emergencySheet"]>().mockRejectedValueOnce({ code: "refused", message: "The vault is locked." }).mockResolvedValue(SHEET)
    mount(
      <BridgesProvider value={fakeBridges({ emergencySheet })}>
        <RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />
      </BridgesProvider>,
    )
    await open("Open: Emergency sheet")
    expect(await screen.findByRole("alert")).toHaveTextContent("The vault is locked.")
    await open("Open: Emergency sheet")
    const dialog = await screen.findByRole("dialog", { name: "Emergency sheet" })
    const paper = within(dialog).getByRole("article", { name: "Emergency sheet" })
    expect(within(paper).getByRole("heading", { name: "If something happens to Sam" })).toBeInTheDocument()
    expect(within(paper).getByText("Where I keep my recovery kit:")).toBeInTheDocument()
    // Black on white in both themes, and printed alone.
    expect(paper).toHaveClass("light")
    expect(paper.closest("[data-print-page]")).not.toBeNull()
  })
})

describe("Check your recovery kit (D1071)", () => {
  const refuse = { code: "refused", message: "Check the fourth group of your recovery code. Kits never use the letter U." }

  it("a slip keeps the form, with the core's sentence under the line it names", async () => {
    const kitVerify = vi.fn(() => Promise.reject(refuse))
    mount(<RecoveryView status={status("drilled")} onChanged={() => {}} onNotice={() => {}} />, { kitVerify })
    const user = userEvent.setup()
    await open("Check again")
    const form = await screen.findByRole("dialog", { name: "Check your recovery kit" })
    expect(within(form).queryByLabelText("Master password")).toBeNull()
    await user.type(within(form).getByLabelText("Or type the Secret Key"), "A1-7GH2K")
    await user.type(within(form).getByLabelText("Recovery code"), "QRST-2345")
    await user.click(within(form).getByRole("button", { name: "Check" }))
    await waitFor(() => expect(kitVerify).toHaveBeenCalledWith({ secretKey: "A1-7GH2K", recoveryCode: "QRST-2345", password: undefined, drill: true }))
    await waitFor(() => expect(within(form).getByLabelText("Recovery code")).toHaveAccessibleDescription(/Check the fourth group/))
    expect(within(form).getByLabelText("Or type the Secret Key")).not.toHaveAccessibleDescription(/fourth group/)
  })

  it("scanning the page fills both lines and checks at once", async () => {
    const onNotice = vi.fn()
    const kitVerify = vi.fn(() => Promise.resolve(["fine"]))
    const kitFrame = vi.fn(() => Promise.resolve({ secret_key: "A1-7GH2K", recovery_code: "QRST-2345" }))
    vi.spyOn(frames, "frameOf").mockReturnValue({ width: 1, height: 1, luma: new Uint8Array(1) })
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: () => Promise.resolve({ getTracks: () => [] }) } }))
    mount(
      <ScanClientProvider value={{ ...noScanClient, kitFrame }}>
        <RecoveryView status={status("created")} onChanged={() => {}} onNotice={onNotice} />
      </ScanClientProvider>,
      { kitVerify },
    )
    await open("Check it")
    await open("Scan")
    await waitFor(() => expect(kitVerify).toHaveBeenCalledWith({ secretKey: "A1-7GH2K", recoveryCode: "QRST-2345", password: undefined, drill: true }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(onNotice).toHaveBeenCalledWith("Your kit opens this vault")
    vi.unstubAllGlobals()
  })

  it("asks for the master password only where this device keeps no Secret Key to compare", async () => {
    mount(<RecoveryView status={status("created", ACCOUNT)} onChanged={() => {}} onNotice={() => {}} />, {}, { secretKeyStatus: () => Promise.resolve({ state: "not-kept", words: "" }) })
    await open("Check it")
    expect(await screen.findByLabelText("Master password")).toHaveAccessibleDescription(/keeps it on this device/)
  })
})
