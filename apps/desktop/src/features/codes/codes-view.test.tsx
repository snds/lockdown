import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "@unicron/ui"

import { ClientProvider, type Client } from "@/core/client"
import type { CodeView, ItemSummary } from "@/core/types"
import { noQuickClient, QuickClientProvider } from "@/features/quick/quick-client"
import { malformedLists } from "@/test/a11y"

import { CodesView } from "./codes-view"

function fakeClient(overrides: Partial<Client>): Client {
  const refuse = () => Promise.reject({ code: "refused", message: "not in this test" })
  const base = new Proxy({} as Client, { get: () => refuse })
  return Object.assign(Object.create(base), overrides)
}

const code = (over: Partial<CodeView>): CodeView => ({
  item_id: "i1",
  field_id: "code.0",
  title: "GitHub (sean)",
  issuer: "GitHub",
  account: "sean",
  variant: "totp",
  digits: 6,
  period: 30,
  current: "482917",
  next: "330558",
  seconds_left: 8,
  counter: null,
  warnings: [],
  ...over,
})

describe("the Codes page (the approved board, D1060)", () => {
  it("with no codes, says so as the page's empty state with Add a code, and adds by paste, never by camera (brief C1; review R5)", async () => {
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([]) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    expect(await screen.findByText("No codes yet.")).toBeInTheDocument()
    expect(screen.getByText("Add one from the set-up link a site gives you.")).toBeInTheDocument()
    const adds = screen.getAllByRole("button", { name: "Add a code" })
    await userEvent.setup().click(adds[adds.length - 1]!)
    const dialog = await screen.findByRole("dialog", { name: "Add a code" })
    expect(within(dialog).getByText("Paste the otpauth:// or steam:// link the site gave you.")).toBeInTheDocument()
    expect(within(dialog).queryByText(/scan|camera/i)).not.toBeInTheDocument()
  })

  it("on a phone the head keeps SIGN IN TV alone: a code is added from the create menu (Lockdown 2)", async () => {
    const width = window.innerWidth
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
    window.dispatchEvent(new Event("resize"))
    try {
      render(
        <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({}), code({ item_id: "i2", title: "Mail", issuer: "Mail" })]) })}>
          <CodesView rows={[]} onChanged={() => {}} />
        </ClientProvider>,
      )
      expect(await screen.findByRole("button", { name: "Sign in TV" })).toBeInTheDocument()
      await waitFor(() => expect(document.querySelectorAll('[data-slot="code-card"]').length).toBeGreaterThan(0))
      expect(screen.queryByRole("button", { name: "Add a code" })).toBeNull()
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
      window.dispatchEvent(new Event("resize"))
    }
  })

  it("the head has the filter, Add a code and Sign in TV, and no count", async () => {
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({}), code({ item_id: "i2", title: "Mail", issuer: "Mail" })]) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    expect(await screen.findByRole("searchbox", { name: "Filter codes" })).toBeInTheDocument()
    expect(screen.queryByText(/Codes ·/)).toBeNull()
    expect(screen.getByRole("heading", { name: "Codes" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add a code" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Sign in TV" })).toBeInTheDocument()
  })

  it("reads a code's digits one by one, never as a number", async () => {
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({})]) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await waitFor(() => expect(list.querySelector('[data-slot="code-card"]')).toBeInTheDocument())
    expect(within(list).getByText("4 8 2, 9 1 7")).toBeInTheDocument()
    expect(within(list).getByText("482 917")).toHaveAttribute("aria-hidden", "true")
  })

  it("filters by title, issuer and account, and says when nothing matches", async () => {
    const many = Array.from({ length: 10 }, (_, i) => code({ item_id: `i${i}`, issuer: i === 3 ? "Fastmail" : `Issuer ${i}`, title: `Item ${i}` }))
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve(many) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const search = await screen.findByRole("searchbox", { name: "Filter codes" })
    // `paste` puts the words in at once: typing them a key at a time is slow on a loaded machine.
    const user = userEvent.setup()
    await user.click(search)
    await user.paste("fastmail")
    const list = screen.getByRole("list", { name: "One-time codes" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(1)
    await user.clear(search)
    await user.paste("nothing here")
    expect(await screen.findByText("No code for nothing here.")).toBeInTheDocument()
  })

  it("in a code's last five seconds Copy takes the next one, and says so", async () => {
    const copyCode = vi.fn<Client["copyCode"]>(() => Promise.resolve({ clears_in_secs: 30, copy: 1 }))
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 4 })]), copyCode })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const pill = await screen.findByRole("timer")
    expect(pill).toHaveAttribute("data-expiring")
    expect(pill.textContent).toMatch(/^0\d$/)
    await userEvent.setup().click(screen.getByRole("button", { name: "Copy next" }))
    await waitFor(() => expect(copyCode).toHaveBeenCalledWith("i1", "code.0", 30, "next", {}))
  })

  it("a protected item's code is dots until Show, which asks the core for it (Sean: always asks before use)", async () => {
    const quickCode = vi.fn(() => Promise.resolve(new TextEncoder().encode("482917")))
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 25 })]) })}>
        <QuickClientProvider value={{ ...noQuickClient, quickCode }}>
          <CodesView rows={[{ id: "i1", kind: "login", state: "live", title: "GitHub", crown_jewel: true } as ItemSummary]} onChanged={() => {}} />
        </QuickClientProvider>
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    const show = await within(list).findByRole("button", { name: "Show" })
    expect(within(list).getByText("Protected")).toBeInTheDocument()
    expect(list.textContent).toContain("••• •••")
    expect(list.textContent).not.toContain("482")
    expect(within(list).queryByRole("button", { name: "Copy" })).toBeNull()
    await userEvent.setup().click(show)
    await waitFor(() => expect(quickCode).toHaveBeenCalledWith("i1", "code.0", {}))
    expect(await within(list).findByText("482 917")).toBeInTheDocument()
    expect(within(list).getByRole("button", { name: "Copy" })).toBeInTheDocument()
  })

  it("a refused Show leaves the dots", async () => {
    const quickCode = vi.fn(() => Promise.reject({ code: "refused", message: "Cancelled; nothing happened." }))
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 25 })]) })}>
        <QuickClientProvider value={{ ...noQuickClient, quickCode }}>
          <CodesView rows={[{ id: "i1", kind: "login", state: "live", title: "GitHub", crown_jewel: true } as ItemSummary]} onChanged={() => {}} />
        </QuickClientProvider>
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await userEvent.setup().click(await within(list).findByRole("button", { name: "Show" }))
    await waitFor(() => expect(quickCode).toHaveBeenCalled())
    expect(list.textContent).toContain("••• •••")
    expect(list.textContent).not.toContain("482")
  })

  it("is a list with one item per code (design review R7)", async () => {
    const { container } = render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({}), code({ item_id: "i2", title: "Mail", issuer: "Mail" })]) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2))
    for (const item of within(list).getAllByRole("listitem")) expect(item.querySelector('[data-slot="code-card"]')).toBeInTheDocument()
    expect(malformedLists(container)).toEqual([])
  })

  it("copies through the core's clipboard path (`copy_code`), never the value through the webview", async () => {
    const copyCode = vi.fn<Client["copyCode"]>(() => Promise.resolve({ clears_in_secs: 30, copy: 1 }))
    const writeText = vi.fn()
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 20 })]), copyCode })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await userEvent.setup().click(await within(list).findByRole("button", { name: "Copy" }))
    await waitFor(() => expect(copyCode).toHaveBeenCalledWith("i1", "code.0", 30, "code", {}))
    expect(writeText).not.toHaveBeenCalled()
  })

  it("a refused copy starts no countdown and says the core's words and the card never says Copied", async () => {
    const copyCode = vi.fn<Client["copyCode"]>(() => Promise.reject({ code: "locked", message: "The vault is locked." }))
    const shown = vi.spyOn(toast, "error")
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 20 })]), copyCode })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await userEvent.setup().click(await within(list).findByRole("button", { name: "Copy" }))
    await waitFor(() => expect(shown).toHaveBeenCalledWith("The vault is locked."))
    expect(list.textContent).not.toContain("Clears in")
    expect(list.textContent).not.toContain("Copied")
    shown.mockRestore()
  })

  it("at the countdown's end the clear names the shell's copy number, so it runs for that copy only", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const copyCode = vi.fn<Client["copyCode"]>(() => Promise.resolve({ clears_in_secs: 30, copy: 7 }))
      const clipboardClear = vi.fn<Client["clipboardClear"]>(() => Promise.resolve(true))
      render(
        <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 25 })]), copyCode, clipboardClear })}>
          <CodesView rows={[]} onChanged={() => {}} />
        </ClientProvider>,
      )
      const list = await screen.findByRole("list", { name: "One-time codes" })
        await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(await within(list).findByRole("button", { name: "Copy" }))
      await waitFor(() => expect(copyCode).toHaveBeenCalled())
      expect(clipboardClear).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(31_000)
      await waitFor(() => expect(clipboardClear).toHaveBeenCalledWith(7))
      expect(clipboardClear).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(list.textContent).toContain("Cleared"))
    } finally {
      vi.useRealTimers()
    }
  })

  it("when the shell leaves the clipboard alone (the person copied something else), the code never says Cleared", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const copyCode = vi.fn<Client["copyCode"]>(() => Promise.resolve({ clears_in_secs: 30, copy: 8 }))
      const clipboardClear = vi.fn<Client["clipboardClear"]>(() => Promise.resolve(false))
      render(
        <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 25 })]), copyCode, clipboardClear })}>
          <CodesView rows={[]} onChanged={() => {}} />
        </ClientProvider>,
      )
      const list = await screen.findByRole("list", { name: "One-time codes" })
        await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(await within(list).findByRole("button", { name: "Copy" }))
      await waitFor(() => expect(copyCode).toHaveBeenCalled())
      await vi.advanceTimersByTimeAsync(31_000)
      await waitFor(() => expect(clipboardClear).toHaveBeenCalledWith(8))
      await vi.advanceTimersByTimeAsync(1_000)
      expect(list.textContent).not.toContain("Cleared")
    } finally {
      vi.useRealTimers()
    }
  })

  it("HOTP: Next code asks the core to move the counter on and shows the code it answers with", async () => {
    const hotp = code({ item_id: "h1", variant: "hotp", current: "969429", next: null, seconds_left: null, counter: 3 })
    const advanceCode = vi.fn<Client["advanceCode"]>(() => Promise.resolve({ code: "338314", counter: 4, version: 2 }))
    const copyCode = vi.fn<Client["copyCode"]>(() => Promise.resolve({ clears_in_secs: 30, copy: 1 }))
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([hotp]), advanceCode, copyCode })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    const next = await screen.findByRole("button", { name: "Next code" })
    expect(next).toBeEnabled()
    expect(list.textContent).toContain("969")
    expect(list.textContent).toContain("Counter")
    expect(screen.queryByRole("timer")).toBeNull()
    const user = userEvent.setup()
    await user.click(next)
    await waitFor(() => expect(advanceCode).toHaveBeenCalledWith("h1", "code.0", {}))
    await waitFor(() => expect(list.textContent).toContain("338"))
    expect(list.textContent).toContain("314")
    // The copy after it goes by id, so the core copies the code for the stored counter.
    await user.click(await within(list).findByRole("button", { name: "Copy" }))
    await waitFor(() => expect(copyCode).toHaveBeenCalledWith("h1", "code.0", 30, "code", {}))
  })

  it("HOTP: a refused step says the core's words and leaves the code as it was", async () => {
    const hotp = code({ item_id: "h1", variant: "hotp", current: "969429", next: null, seconds_left: null, counter: 3 })
    const advanceCode = vi.fn<Client["advanceCode"]>(() => Promise.reject({ code: "locked", message: "The vault is locked." }))
    const shown = vi.spyOn(toast, "error")
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([hotp]), advanceCode })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    const list = await screen.findByRole("list", { name: "One-time codes" })
    await userEvent.setup().click(await screen.findByRole("button", { name: "Next code" }))
    await waitFor(() => expect(shown).toHaveBeenCalledWith("The vault is locked."))
    expect(list.textContent).toContain("969")
    expect(screen.getByRole("button", { name: "Next code" })).toBeEnabled()
    shown.mockRestore()
  })

  it("a code's ⋯ holds Open item and Show large type, never the Copy that stands beside it", async () => {
    const onOpenItem = vi.fn()
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({ seconds_left: 20 })]) })}>
        <CodesView rows={[]} onChanged={() => {}} onOpenItem={onOpenItem} />
      </ClientProvider>,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: /More actions for GitHub/ }))
    expect(await screen.findByRole("menuitem", { name: "Show large type" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Copy" })).toBeNull()
    await user.click(screen.getByRole("menuitem", { name: "Open item" }))
    expect(onOpenItem).toHaveBeenCalledWith("i1")
  })

  it("without a way to open the item, the ⋯ offers no Open item", async () => {
    render(
      <ClientProvider value={fakeClient({ codes: () => Promise.resolve([code({})]) })}>
        <CodesView rows={[]} onChanged={() => {}} />
      </ClientProvider>,
    )
    await userEvent.setup().click(await screen.findByRole("button", { name: /More actions for GitHub/ }))
    expect(await screen.findByRole("menuitem", { name: "Show large type" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Open item" })).not.toBeInTheDocument()
  })
})
