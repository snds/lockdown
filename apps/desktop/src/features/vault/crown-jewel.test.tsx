import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { GateProvider } from "@/app/gate"
import { ClientProvider, type Client } from "@/core/client"
import type { FieldView, GateInput } from "@/core/types"

import { ItemCrownJewel } from "./crown-jewel"
import { ItemField } from "./item-field"

const field: FieldView = { field_id: "phrase", label: "Recovery phrase", kind: "hidden", hidden: true, value: null, mask: "••••••••" }
const SECRET = "abandon ability able"

function fakeClient(overrides: Partial<Client>): Client {
  const refuse = () => Promise.reject({ code: "refused", message: "not in this test" })
  const base = new Proxy({} as Client, { get: () => refuse })
  return Object.assign(Object.create(base), overrides)
}

/** This computer: a platform check for `use`, the account password for `reveal` (D101). */
function crownJewelClient(over: Partial<Client> = {}) {
  const reveal = vi.fn((_id: string, _f: string, gate?: GateInput) =>
    gate?.password === "correct horse"
      ? Promise.resolve(new TextEncoder().encode(SECRET))
      : gate?.password !== undefined
        ? Promise.reject({ code: "refused", message: "the password didn't match" })
        : Promise.reject({ code: "approval_needed", detail: "password", message: "your account password is needed to reveal this protected value" }),
  )
  const copySecret = vi.fn<Client["copySecret"]>((_id, _f, _s, gate?: GateInput) =>
    gate?.password === undefined || gate.password === "correct horse"
      ? Promise.resolve({ clears_in_secs: 30, copy: 1 })
      : Promise.reject({ code: "refused", message: "the password didn't match" }),
  )
  const client = fakeClient({
    approvalRoute: (kind) => Promise.resolve(kind === "reveal" ? { route: "password", method: "password" } : { route: "platform", method: "Touch ID" }),
    reveal,
    copySecret,
    ...over,
  })
  return { client, reveal, copySecret }
}

function mount(client: Client) {
  return render(
    <ClientProvider value={client}>
      <GateProvider>
        <ItemCrownJewel title="Ledger">
          <ItemField itemId="i1" field={field} onNotice={() => {}} />
        </ItemCrownJewel>
      </GateProvider>
    </ClientProvider>,
  )
}

const confirmButton = () => screen.getByRole("button", { name: "Confirm" })

describe("the crown-jewel treatment on this host (D98, D101)", () => {
  it("draws the surface in the app and reveals after the password gate, judged by the core", async () => {
    const { client, reveal } = crownJewelClient()
    const { container } = mount(client)
    const user = userEvent.setup()
    expect(screen.getByRole("region", { name: "Crown jewel: Ledger" })).toBeInTheDocument()
    expect(screen.getByText("Crown jewel")).toBeInTheDocument()

    // Inside the surface the reveal is a tap, whatever the setting says
    // (the default is hold): the component does it, the host forces nothing.
    await user.click(await screen.findByRole("button", { name: "Show Recovery phrase" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("Confirm it's you")
    expect(dialog).toHaveTextContent("To show Ledger")
    await user.type(screen.getByLabelText("Account password"), "correct horse")
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    await user.click(confirmButton())

    await waitFor(() => expect(container.textContent).toContain(SECRET))
    expect(reveal).toHaveBeenCalledWith("i1", "phrase", { password: "correct horse" })
    expect(reveal).toHaveBeenCalledTimes(1)
  })

  it("asks again with the tries left when the core says the password didn't match", async () => {
    const { client, reveal } = crownJewelClient()
    const { container } = mount(client)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Show Recovery phrase" }))
    await screen.findByRole("dialog")
    await user.type(screen.getByLabelText("Account password"), "hunter2")
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    await user.click(confirmButton())

    const again = await screen.findByText("That isn't the master password. 2 tries left.")
    expect(again).toBeInTheDocument()
    await user.type(screen.getByLabelText("Account password"), "correct horse")
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    await user.click(confirmButton())
    await waitFor(() => expect(container.textContent).toContain(SECRET))
    expect(reveal).toHaveBeenCalledTimes(2)
  })

  it("copies by reference after the platform's own check: nothing is fetched for the webview", async () => {
    const { client, reveal, copySecret } = crownJewelClient()
    mount(client)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Copy Recovery phrase" }))
    await waitFor(() => expect(copySecret).toHaveBeenCalledWith("i1", "phrase", 30, {}))
    expect(reveal).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("copies after the password on a computer with no platform check: the proof rides the copy, still nothing fetched", async () => {
    const { client, reveal, copySecret } = crownJewelClient({ approvalRoute: () => Promise.resolve({ route: "password", method: "password" }) })
    mount(client)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Copy Recovery phrase" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("To use Ledger")
    await user.type(screen.getByLabelText("Account password"), "correct horse")
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    await user.click(confirmButton())
    await waitFor(() => expect(copySecret).toHaveBeenCalledWith("i1", "phrase", 30, { password: "correct horse" }))
    expect(reveal).not.toHaveBeenCalled()
  })

  it("names the platform's check where there is one, and says the password for both where there is none (`biometricName={null}`)", async () => {
    const user = userEvent.setup()
    const platform = mount(crownJewelClient().client)
    await user.click(await screen.findByRole("button", { name: "What crown jewel means" }))
    expect(await screen.findByText("To use it, Touch ID confirms it's you, every time.")).toBeInTheDocument()
    platform.unmount()

    const approvalRoute = vi.fn<Client["approvalRoute"]>(() => Promise.resolve({ route: "password", method: "password" }))
    mount(crownJewelClient({ approvalRoute }).client)
    await waitFor(() => expect(approvalRoute).toHaveBeenCalledWith("use"))
    await user.click(screen.getByRole("button", { name: "What crown jewel means" }))
    expect(await screen.findByText("To use it, show it in full or export it, you type your account password, every time.")).toBeInTheDocument()
    expect(screen.queryByText(/your account password confirms/)).not.toBeInTheDocument()
  })

  it("while the gate asks, the field's ⋯, which holds Show large type, can't be reached, as the field's own buttons are (design review R4)", async () => {
    const { client } = crownJewelClient()
    render(
      <ClientProvider value={client}>
        <GateProvider>
          <ItemCrownJewel title="Ledger">
            <ItemField itemId="i1" field={field} largeType="Recovery phrase · Ledger" onNotice={() => {}} />
          </ItemCrownJewel>
        </GateProvider>
      </ClientProvider>,
    )
    const user = userEvent.setup()
    const more = () => screen.getByRole("button", { name: "More actions for Recovery phrase", hidden: true })
    expect(more()).toBeEnabled()
    await user.click(await screen.findByRole("button", { name: "Show Recovery phrase" }))
    await screen.findByRole("dialog")
    // The field's reveal is off, and its ⋯ is behind the question.
    await waitFor(() => expect(screen.getByRole("button", { name: /Recovery phrase/, hidden: true, pressed: false })).toBeDisabled())
    expect(screen.queryByRole("button", { name: "More actions for Recovery phrase" })).not.toBeInTheDocument()
    // The gate arms its buttons after a moment, Cancel too.
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled())
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    expect(await screen.findByRole("button", { name: "More actions for Recovery phrase" })).toBeEnabled()
  })

  it("a crown jewel's large type asks it's you first, then shows the value in the viewer (brief I9)", async () => {
    const { client, reveal } = crownJewelClient()
    render(
      <ClientProvider value={client}>
        <GateProvider>
          <ItemCrownJewel title="Ledger">
            <ItemField itemId="i1" field={field} largeType="Recovery phrase · Ledger" onNotice={() => {}} />
          </ItemCrownJewel>
        </GateProvider>
      </ClientProvider>,
    )
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await user.click(await screen.findByRole("button", { name: "More actions for Recovery phrase" }))
    const rows = await screen.findAllByRole("menuitem")
    expect(rows[0]).toHaveTextContent("Show large type")
    await user.click(rows[0]!)
    // Nothing is read before the gate: the core refuses without the proof, and the gate asks.
    expect(await screen.findByText("Confirm it's you")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Account password"), "correct horse")
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    await user.click(confirmButton())
    await waitFor(() => expect(reveal).toHaveBeenLastCalledWith("i1", "phrase", { password: "correct horse" }))
    expect(await screen.findByRole("img", { name: /^a, b, a, pause/ })).toBeInTheDocument()
    // Read once with the proof, and not again: the gate asked once.
    await new Promise((r) => setTimeout(r, 200))
    expect(reveal).toHaveBeenLastCalledWith("i1", "phrase", { password: "correct horse" })
    expect(screen.queryByText("Confirm it's you")).toBeNull()
    expect(reveal).toHaveBeenCalledTimes(2)
  })
})
