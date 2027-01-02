import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { GateProvider } from "@/app/gate"
import { ClientProvider, type Client } from "@/core/client"
import type { ExportPreview, GateInput, Made } from "@/core/types"
import { fakeClient } from "@/test/fake-client"

import { ExportDialog } from "./export-dialog"
import { carriesLine, folderOf, leftOutLine, passwordProblem } from "./export-model"

const WORDS = "plum-orbit-lantern-crate-sway"

const preview = (format: ExportPreview["format"]): ExportPreview => ({
  format,
  items: 12,
  attachments: format === "lockdown" ? 2 : 0,
  crown_jewels_included: 0,
  crown_jewels_left_out: 1,
  left_out: [{ id: "w", title: "Cold wallet", kind: "crypto-wallet", reason: "It's protected" }],
  dropped: format === "csv" ? ["3 items that aren't logins: a CSV holds logins only"] : [],
  encrypted: false,
})

function mount(over: Partial<Client>) {
  const exportChoose = vi.fn<Client["exportChoose"]>(() => Promise.resolve({ token: 4, path: "/home/ada/out", name: "out" }))
  const exportSave = vi.fn<Client["exportSave"]>((input, gate?: GateInput) =>
    gate?.confirmed
      ? Promise.resolve({ path: "/home/ada/out", bytes: 100, preview: { ...preview(input.format as ExportPreview["format"]), encrypted: !!input.password } })
      : Promise.reject({ code: "approval_needed", detail: "window", message: "confirm in this window to export the vault" }),
  )
  const client = fakeClient({
    exportPreview: (f) => Promise.resolve(preview(f as ExportPreview["format"])),
    approvalRoute: () => Promise.resolve({ route: "window", method: "window" }),
    exportChoose,
    exportSave,
    makeSecret: () => Promise.resolve({ made: 5 } as Made),
    madeSecret: () => Promise.resolve(new TextEncoder().encode(WORDS)),
    dropMade: () => Promise.resolve(),
    ...over,
  })
  const onNotice = vi.fn()
  render(
    <ClientProvider value={client}>
      <GateProvider>
        <ExportDialog open onClose={() => {}} onNotice={onNotice} />
      </GateProvider>
    </ClientProvider>,
  )
  return { exportChoose, exportSave, onNotice }
}

const passes = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(await screen.findByRole("dialog", { name: "Export the vault?" })).getByRole("button", { name: "Export" }))

describe("export (the approved board, D1070)", () => {
  it("a locked backup comes with a password Lockdown made, and saves where the person chose", async () => {
    const exportShow = vi.fn<Client["exportShow"]>(() => Promise.resolve())
    const { exportChoose, exportSave } = mount({ exportShow })
    const user = userEvent.setup()
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])
    expect(screen.getByRole("radio", { name: "Lockdown backup" })).toBeChecked()
    await waitFor(() => expect(screen.getByLabelText("Password for this file")).toHaveValue(WORDS))
    expect(await screen.findByText("12 items, 2 attachments")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Save file" }))
    await passes(user)
    expect(await screen.findByRole("status")).toHaveTextContent("Backup saved")
    expect(exportChoose).toHaveBeenCalledWith("lockdown", true)
    const input = exportSave.mock.calls.at(-1)![0]
    expect(input).toMatchObject({ target: 4, format: "lockdown", plainConfirmed: false })
    expect(input.password).toHaveLength(WORDS.length)
    expect(input.password!.every((b) => b === 0)).toBe(true)
    await user.click(screen.getByRole("button", { name: /^Show in/ }))
    expect(exportShow).toHaveBeenCalled()
  })

  it("takes the person's own password, not one too short, and stops offering to copy the made one", async () => {
    const { exportChoose } = mount({})
    const user = userEvent.setup()
    const field = screen.getByLabelText("Password for this file")
    await waitFor(() => expect(field).toHaveValue(WORDS))
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument()
    await user.clear(field)
    await user.type(field, "short")
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "Save file" }))
    expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument()
    expect(exportChoose).not.toHaveBeenCalled()
  })

  it("a file with no password says so, and its button is the yes", async () => {
    const { exportSave } = mount({})
    const user = userEvent.setup()
    await user.click(screen.getByRole("radio", { name: "File for another app" }))
    expect(screen.queryByLabelText("Password for this file")).toBeNull()
    expect(screen.getByText(/Anyone who gets this file can read every password/)).toBeInTheDocument()
    expect(await screen.findByText(/3 items that aren't logins/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Save without a password" }))
    await passes(user)
    expect(await screen.findByRole("status")).toHaveTextContent("File saved")
    expect(screen.getByText(/Delete it once the other app has it/)).toBeInTheDocument()
    expect(exportSave.mock.calls.at(-1)![0]).toMatchObject({ format: "csv", plainConfirmed: true, password: undefined })
  })

  it("closing the save dialog writes nothing", async () => {
    const { exportSave } = mount({ exportChoose: () => Promise.resolve(null) })
    const user = userEvent.setup()
    await screen.findByText(/12 items/)
    await waitFor(() => expect(screen.getByLabelText("Password for this file")).toHaveValue(WORDS))
    await user.click(screen.getByRole("button", { name: "Save file" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Save file" })).toBeEnabled())
    expect(exportSave).not.toHaveBeenCalled()
  })

  it("protected items stay out until chosen, and choosing asks first", async () => {
    let included = false
    const setExportOptIn = vi.fn<Client["setExportOptIn"]>((_id, next, gate?: GateInput) => {
      if (next && !gate?.confirmed) return Promise.reject({ code: "approval_needed", detail: "window", message: "confirm in this window" })
      included = next
      return Promise.resolve(2)
    })
    const exportPreview = vi.fn<Client["exportPreview"]>((f) =>
      Promise.resolve(included ? { ...preview("lockdown"), crown_jewels_included: 1, crown_jewels_left_out: 0, left_out: [] } : preview(f as ExportPreview["format"])),
    )
    mount({ setExportOptIn, exportPreview })
    const user = userEvent.setup()
    expect(await screen.findByText("1 protected item stays out")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Choose" }))
    await user.click(screen.getByRole("switch", { name: "Cold wallet" }))
    await user.click(within(await screen.findByRole("dialog", { name: "Go ahead?" })).getByRole("button", { name: "Continue" }))
    await waitFor(() => expect(screen.getByRole("switch", { name: "Cold wallet" })).toBeChecked())
    await user.click(screen.getByRole("button", { name: "Done" }))
    expect(await screen.findByText("12 items, 2 attachments, 1 protected")).toBeInTheDocument()
    expect(screen.queryByText(/stays out/)).toBeNull()
  })

  it("a locked Lockdown backup counts every protected item; the readable one leaves them out (doc 48)", async () => {
    const exportPreview = vi.fn<Client["exportPreview"]>((f, _vault, sealed) =>
      Promise.resolve(f === "lockdown" && sealed ? { ...preview("lockdown"), crown_jewels_included: 1, crown_jewels_left_out: 0, left_out: [], crown_jewels_all: true } : preview(f as ExportPreview["format"])),
    )
    mount({ exportPreview })
    const user = userEvent.setup()
    expect(await screen.findByText("12 items, 2 attachments, 1 protected")).toBeInTheDocument()
    expect(exportPreview).toHaveBeenCalledWith("lockdown", null, true)
    await user.click(screen.getByRole("radio", { name: "File for another app" }))
    await user.selectOptions(screen.getByRole("combobox", { name: "Kind of file" }), "lockdown")
    expect(await screen.findByText("1 protected item stays out")).toBeInTheDocument()
    expect(exportPreview).toHaveBeenLastCalledWith("lockdown", null, false)
  })
})

describe("the export wording", () => {
  it("checks passwords and counts what stays out", () => {
    expect(passwordProblem("short", "short")).toMatch(/at least 8/)
    expect(passwordProblem("long enough", "long enough")).toBeNull()
    expect(leftOutLine({ ...preview("cxf"), crown_jewels_left_out: 0, left_out: [] })).toBeNull()
    expect(carriesLine({ ...preview("csv"), items: 1 })).toBe("1 login")
    expect(folderOf("/Users/sam/Desktop/lockdown-export.ldx")).toBe("/Users/sam/Desktop")
    expect(folderOf("C:\\Users\\sam\\out.ldx")).toBe("C:\\Users\\sam")
  })
})
