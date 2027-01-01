import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { ClientProvider, type Client } from "@/core/client"
import type { Chosen, ImportPreview } from "@/core/types"
import { fakeClient } from "@/test/fake-client"

import { ImportWizard } from "./import-wizard"
import { appOf, confirmWords, doneTitle, kindName, passwordAsked, previewTitle, restoreOverline } from "./import-model"

const preview: ImportPreview = {
  token: 7,
  format: "bitwarden",
  format_name: "Bitwarden (.json)",
  total: 5,
  by_kind: [
    { kind: "note", name: "Note", count: 1 },
    { kind: "login", name: "Login", count: 3 },
    { kind: "card", name: "Payment card", count: 1 },
  ],
  attachments: 0,
  crown_jewels: 1,
  new: 5,
  updated: 0,
  unchanged: 0,
  problems: ["1 items in Bitwarden's trash were left out"],
  item_notes: ["Example Forum: 'Linked username' is a linked field in Bitwarden"],
}

const chosen: Chosen = { token: 3, path: "/Users/ada/export.json", name: "export.json" }
const report = { imported: 5, updated: 0, unchanged: 0, notes: [] }
const refuse = (message: string) => Promise.reject({ code: "refused", message })

interface Mounted {
  restore?: string
  dropped?: Chosen
  onFindDuplicates?: () => void
}

function mount(over: Partial<Client>, { restore, dropped, onFindDuplicates }: Mounted = {}) {
  const onImported = vi.fn()
  const onClose = vi.fn()
  const client = fakeClient({
    importChoose: () => Promise.resolve(chosen),
    importPreview: () => Promise.resolve(preview),
    importCommit: () => Promise.resolve(report),
    importCancel: () => Promise.resolve(),
    ...over,
  })
  render(
    <ClientProvider value={client}>
      <ImportWizard
        open
        dropped={dropped}
        restore={restore}
        restoreMadeAt={restore ? new Date(2026, 10, 13, 9, 0).getTime() / 1000 : null}
        onClose={onClose}
        onImported={onImported}
        onFindDuplicates={onFindDuplicates}
      />
    </ClientProvider>,
  )
  return { onImported, onClose }
}

describe("import (the approved board, D1070)", () => {
  it("chooses a file, shows what's in it, imports it, then deletes the file", async () => {
    const importPreview = vi.fn<Client["importPreview"]>(() => Promise.resolve(preview))
    const importCommit = vi.fn<Client["importCommit"]>(() => Promise.resolve(report))
    const importDeleteFile = vi.fn<Client["importDeleteFile"]>(() => Promise.resolve())
    const onFindDuplicates = vi.fn()
    const { onImported, onClose } = mount({ importPreview, importCommit, importDeleteFile, duplicates: () => Promise.resolve([{}, {}] as never) }, { onFindDuplicates })
    const user = userEvent.setup()
    expect(await screen.findByRole("dialog", { name: "Import 5 items from Bitwarden?" })).toBeInTheDocument()
    expect(importPreview).toHaveBeenCalledWith({ file: 3, format: "auto", password: undefined, vault: null })
    const kinds = screen.getByRole("group", { name: "What's in it" })
    expect(kinds.textContent).toMatch(/^Logins3Note1Payment card1$/)
    expect(screen.getByText("1 will be protected")).toBeInTheDocument()
    // What can't come along waits until asked for.
    expect(screen.getByText(/linked field/)).not.toBeVisible()
    await user.click(screen.getByRole("button", { name: /^What can't come along/ }))
    expect(screen.getByText(/linked field/)).toBeVisible()

    await user.click(screen.getByRole("button", { name: "Import 5 items" }))
    expect(await screen.findByRole("status")).toHaveTextContent("5 items are in")
    expect(importCommit).toHaveBeenCalledWith(7)
    expect(onImported).toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Delete file" }))
    expect(await screen.findByText("export.json is deleted")).toBeInTheDocument()
    expect(importDeleteFile).toHaveBeenCalledWith(3)

    expect(screen.getByText("2 logins look saved twice")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Review" }))
    expect(onFindDuplicates).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it("a file the core can't delete says why, and stays", async () => {
    mount({ importDeleteFile: () => refuse("Lockdown isn't allowed to delete that file; delete it yourself") })
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Import 5 items" }))
    await user.click(await screen.findByRole("button", { name: "Delete file" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("delete it yourself")
    expect(screen.queryByText("export.json is deleted")).toBeNull()
  })

  it("asks for the file's own password, and again when it was wrong; such a file is no danger on disk", async () => {
    let tries = 0
    const importPreview = vi.fn<Client["importPreview"]>((input) => {
      tries += 1
      if (!input.password) return refuse("this file is protected with a password; type it to open the file")
      if (tries === 2) return refuse("that password didn't open the file, or the file was changed after it was made")
      return Promise.resolve(preview)
    })
    mount({ importPreview })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText("Password for export.json"), "nope")
    await user.click(screen.getByRole("button", { name: "Open" }))
    expect(await screen.findByText("That password didn't open the file. Try again.")).toBeInTheDocument()
    expect(screen.getByLabelText("Password for export.json")).toHaveValue("")
    await user.type(screen.getByLabelText("Password for export.json"), "fixture-password")
    await user.click(screen.getByRole("button", { name: "Open" }))
    await user.click(await screen.findByRole("button", { name: "Import 5 items" }))
    const last = importPreview.mock.calls.at(-1)![0]
    // The password went as bytes, and the window wiped its copy after the call.
    expect(last.password).toHaveLength("fixture-password".length)
    expect(last.password!.every((b) => b === 0)).toBe(true)
    expect(await screen.findByText("5 items are in")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Delete file" })).toBeNull()
  })

  it("asks which app only when the core can't tell", async () => {
    const importPreview = vi.fn<Client["importPreview"]>((input) =>
      input.format === "auto" ? refuse("Lockdown couldn't tell which app made this file; pick the app from the list") : Promise.resolve(preview),
    )
    mount({ importPreview, importFormats: () => Promise.resolve([{ id: "lastpass", name: "LastPass (.csv)", how: "In LastPass: Advanced options, Export.", may_need_password: false }]) })
    const user = userEvent.setup()
    expect(await screen.findByRole("dialog", { name: "Which app is this from?" })).toBeInTheDocument()
    await screen.findByRole("option", { name: "LastPass (.csv)" })
    await user.selectOptions(screen.getByLabelText("App"), "lastpass")
    await user.click(screen.getByRole("button", { name: "Open" }))
    expect(await screen.findByRole("button", { name: "Import 5 items" })).toBeInTheDocument()
    expect(importPreview).toHaveBeenLastCalledWith(expect.objectContaining({ format: "lastpass" }))
  })

  it("a file dropped on the window skips the computer's dialog", async () => {
    const importChoose = vi.fn<Client["importChoose"]>()
    const importPreview = vi.fn<Client["importPreview"]>(() => Promise.resolve(preview))
    mount({ importChoose, importPreview }, { dropped: { ...chosen, token: 9 } })
    await screen.findByRole("button", { name: "Import 5 items" })
    expect(importChoose).not.toHaveBeenCalled()
    expect(importPreview).toHaveBeenCalledWith(expect.objectContaining({ file: 9 }))
  })

  it("closing the computer's dialog closes Import", async () => {
    const { onClose } = mount({ importChoose: () => Promise.resolve(null) })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("restores a backup from the folder without picking a file", async () => {
    const backupRestorePreview = vi.fn<Client["backupRestorePreview"]>(() =>
      Promise.resolve({ ...preview, format: "lockdown", format_name: "A Lockdown backup", new: 1, updated: 1, unchanged: 3 }),
    )
    mount({ backupRestorePreview }, { restore: "lockdown-backup-20261018-000000.lockdown" })
    const dialog = await screen.findByRole("dialog", { name: "Restore 2 items?" })
    expect(backupRestorePreview).toHaveBeenCalledWith("lockdown-backup-20261018-000000.lockdown", undefined)
    expect(within(dialog).getByText("1 changed since the backup")).toBeInTheDocument()
    expect(within(dialog).getByText("3 are already here")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Restore 2 items" })).toBeEnabled()
    expect(screen.getByText(/^Restore · Nov 13(, 2026)?, 09:00$/)).toBeInTheDocument()
  })

  it("nothing new leaves nothing to press but Close", async () => {
    mount({ importPreview: () => Promise.resolve({ ...preview, new: 0, unchanged: 5 }) })
    const dialog = await screen.findByRole("dialog", { name: "Nothing new in this file" })
    expect(within(dialog).queryByRole("button", { name: /^Import/ })).toBeNull()
    // The dialog's own close button, and the footer's.
    expect(within(dialog).getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0)
  })

  it("a file the core refuses says why and offers another", async () => {
    const importChoose = vi.fn<Client["importChoose"]>(() => Promise.resolve(chosen))
    mount({ importChoose, importPreview: () => refuse("This isn't a file Lockdown can read.") })
    const user = userEvent.setup()
    expect(await screen.findByRole("alert")).toHaveTextContent("This isn't a file Lockdown can read.")
    await user.click(screen.getByRole("button", { name: "Choose another file" }))
    await waitFor(() => expect(importChoose).toHaveBeenCalledTimes(2))
  })
})

describe("the import wording", () => {
  it("says what happened in plain words", () => {
    expect(passwordAsked({ code: "refused", message: "this file is protected with a password; type it" })).toBe("needed")
    expect(passwordAsked({ code: "refused", message: "something else" })).toBeNull()
    expect(appOf({ ...preview, format_name: "1Password (.1pux)" })).toBe("1Password")
    expect(appOf({ ...preview, format_name: "Another app's CSV" })).toBeNull()
    expect(previewTitle({ ...preview, new: 1, format_name: "A Lockdown backup" }, false)).toBe("Import 1 item?")
    expect(previewTitle({ ...preview, total: 0 }, false)).toBe("Nothing in this file to import")
    expect(confirmWords({ ...preview, new: 1 }, true)).toBe("Restore 1 item")
    expect(kindName({ kind: "identity", name: "Identity", count: 2 })).toBe("Identities")
    expect(kindName({ kind: "passkey", name: "Passkey", count: 2 })).toBe("Passkeys")
    expect(restoreOverline(null)).toBe("Restore")
    expect(doneTitle({ imported: 0, updated: 2, unchanged: 1, notes: [] })).toBe("2 items are in")
    expect(doneTitle({ imported: 0, updated: 0, unchanged: 1, notes: [] })).toBe("Nothing changed")
  })
})
