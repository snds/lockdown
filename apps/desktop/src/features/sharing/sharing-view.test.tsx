import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { vi } from "vitest"

import { AppFrame, spellDigitGroups, splitDigitGroups } from "@unicron/ui"

import { GateProvider } from "@/app/gate"
import { UnderPageHead, WaitingHost } from "@/app/needs-you"
import { SettingsProvider } from "@/app/settings"
import { ClientProvider } from "@/core/client"
import type { VaultView } from "@/core/types"
import { VaultsProvider } from "@/features/organization/vaults-context"
import { fakeClient } from "@/test/fake-client"
import { fakeSharing } from "@/test/fake-sharing"

import { asksForYours, requestWords, shownGrants, stayOutLine, vaultNames } from "./emergency-model"
import { RESET_HINT, RESET_TITLE, letBackInNotice } from "./key-resets-words"
import { OFFLINE_REASON } from "./people-section"
import { SharingClientProvider, type ContactView, type EmergencyView, type SharingClient, type SharingOverview, type VaultSharingView } from "./sharing-client"
import { PAUSED_TITLE } from "./sharing-paused"
import { SharingView } from "./sharing-view"

const bob: ContactView = {
  account_id: "acc-bob",
  login: "bob@example.com",
  persona: "p-bob",
  fingerprint: "12345 67890 12345 67890 12345 67890",
  qr: "lockdown:contact:v1:acc-bob:00",
  verified: false,
  devices: 2,
  log_index: 4,
}

const personal: VaultView = { id: "v1", name: "Personal", primary: true, items: 3, trash_days: 30, folders: [] }
const MY_FINGERPRINT = "11111 22222 33333 44444 55555 66666"
/** What a screen reader hears of a fingerprint in DigitGroups: one character at a time, a pause at each group. */
const heard = (label: string, code: string) => `${label}: ${spellDigitGroups(splitDigitGroups(code))}`

const CODE = `${bob.fingerprint} ${MY_FINGERPRINT}`
const CHANGE = { account_id: "acc-bob", login: "bob@example.com", words: "bob@example.com's keys changed. Accept their changes?", waiting: "3 changes in Family wait.", code: CODE }

function overview(over: Partial<SharingOverview> = {}): SharingOverview {
  return {
    online: true,
    fingerprint: MY_FINGERPRINT,
    fingerprint_qr: "lockdown:contact:v1:me:00",
    contacts: [{ ...bob, code: CODE }],
    vaults: [],
    households: [],
    sent: [],
    received: [],
    emergency: [],
    waiting_on_you: 0,
    ...over,
  }
}

function grant(over: Partial<EmergencyView>): EmergencyView {
  return { grant_id: "g1", mine: true, other: "bob@example.com", state: "invited", wait_days: 7, vaults: ["v1"], release_at: null, history: [], ...over }
}

const client = fakeClient({ clipboardClear: () => Promise.resolve(true), clipboardHolds: () => Promise.resolve(true) })

/** Sharing as the shell draws it at 1440: the frame, the gate, the needs-you host on Sharing and its block. */
function Screen({ sharing, vaults = [personal], onNotice = () => {}, children }: { sharing: SharingClient; vaults?: VaultView[]; onNotice?: (t: string) => void; children?: ReactNode }) {
  return (
    <ClientProvider value={client}>
      <SettingsProvider>
        <GateProvider>
          <AppFrame layout="expanded">
            <WaitingHost place={{ sharing: true, item: null }}>
              <VaultsProvider value={{ vaults, reload: () => {} }}>
                <SharingClientProvider value={sharing}>
                  <UnderPageHead>
                    <SharingView rows={[]} onOpenItem={() => {}} onChanged={() => {}} onNotice={onNotice} />
                  </UnderPageHead>
                  {children}
                </SharingClientProvider>
              </VaultsProvider>
            </WaitingHost>
          </AppFrame>
        </GateProvider>
      </SettingsProvider>
    </ClientProvider>
  )
}

function mount(sharing: SharingClient, vaults: VaultView[] = [personal]) {
  return render(<Screen sharing={sharing} vaults={vaults} />)
}

const empty = { sends: () => Promise.resolve([]), requests: () => Promise.resolve([]) }
const blocks = () => document.querySelectorAll('[data-slot="needs-you"]')

/** Opens a tab by its name (the count follows the name). */
async function openTab(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole("tab", { name: new RegExp(`^${name}`) }))
}

/** Opens a person's detail from the People list. */
async function openPerson(user: ReturnType<typeof userEvent.setup>, login: string) {
  const people = await screen.findByRole("list", { name: "People" })
  await user.click(within(people).getByRole("button", { name: login }))
  return screen.findByRole("region", { name: "People: open" })
}

/** Opens a vault's members from the Vaults tab. */
async function openVault(user: ReturnType<typeof userEvent.setup>, name: string) {
  await openTab(user, "Vaults")
  const list = await screen.findByRole("list", { name: "Vaults" })
  await user.click(within(list).getByRole("button", { name }))
  return screen.findByRole("region", { name: "Vaults: open" })
}

describe("the Sharing screen", () => {
  it("one column: the name, one line, Invite someone, and a row a person with what they can open (D1061)", async () => {
    const family: VaultSharingView = {
      vault_id: "v1",
      shared: true,
      kind: "shared",
      right: "manage",
      can_manage: true,
      members: [{ account_id: "acc-bob", login: "bob@example.com", right: "edit", right_words: "Edit", owner: false, you: false, verified: false }],
      history: [],
      blocked: null,
    }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ vaults: [family], emergency: [grant({ state: "accepted" })] })) }))
    const people = await screen.findByRole("list", { name: "People" })
    expect(within(people).getByRole("listitem")).toHaveTextContent("Personal, can edit · Emergency contact")
    expect(screen.getByRole("heading", { level: 1, name: "Sharing" })).toBeInTheDocument()
    expect(screen.getByText("Who can open what you share, and what's shared with you.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Invite someone" })).toBeInTheDocument()
    expect(screen.queryByText("You're offline.")).not.toBeInTheDocument()
  })

  it("four tabs, People first; a person takes the page, and People goes back", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()) }))
    const tabs = await screen.findAllByRole("tab")
    expect(tabs.map((t) => t.textContent)).toEqual(["People", "Vaults", "Links", "Emergency"])
    expect(tabs[0]).toHaveAttribute("aria-selected", "true")
    const user = userEvent.setup()
    await openPerson(user, "bob@example.com")
    expect(screen.queryByRole("list", { name: "People" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "People" }))
    expect(await screen.findByRole("list", { name: "People" })).toBeInTheDocument()
  })

  it("Your code shows your fingerprint as a QR code and in groups", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()) }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Your code" }))
    const dialog = await screen.findByRole("dialog", { name: "Your code" })
    expect(within(dialog).getByRole("img", { name: /QR code of your fingerprint/ })).toBeInTheDocument()
    expect(within(dialog).getByText(heard("Your fingerprint", MY_FINGERPRINT))).toBeInTheDocument()
  })

  it("a split view: says what is paused and why, in the core's words, with See status", async () => {
    const paused =
      "Sharing is paused: this server's public log doesn't match a mirror, and a server showing two histories could swap someone's keys. Until it clears, Lockdown won't look anyone up or check their keys with a phrase, share a vault or an item, make share or request links, name an emergency contact or open emergency access. Your vault still opens and syncs."
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ paused })) }))
    const alert = await screen.findByText(/^Sharing is paused/)
    expect(alert.closest("[role=alert]")).toHaveTextContent(PAUSED_TITLE)
    expect(alert).toHaveTextContent("name an emergency contact")
    expect(within(alert.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "See status" })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole("button", { name: "Invite someone" }))
    expect(within(await screen.findByRole("dialog")).getByRole("button", { name: "Look up" })).toBeDisabled()
  })

  it("someone who reset their account is the needs-you on Sharing, never a dialog, until it is answered", async () => {
    const reset = { account_id: "acc-bob", login: "bob@example.com", words: "bob@example.com reset their account. Let them back in?", seen_at: 0 }
    const letBackIn = vi.fn(() => Promise.resolve("bob@example.com"))
    const notices: string[] = []
    const sharing = fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ resets: [reset] })), letBackIn })
    const { unmount } = render(<Screen sharing={sharing} onNotice={(t) => notices.push(t)} />)
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await waitFor(() => expect(blocks()).toHaveLength(1))
    const block = blocks()[0] as HTMLElement
    expect(block).toHaveAttribute("data-needs-you-row", "6")
    expect(block).toHaveAccessibleName(RESET_TITLE)
    expect(block).toHaveTextContent(RESET_HINT)
    expect(block).toHaveTextContent("bob@example.com reset their account. Let them back in?")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    // Their detail says what yes means, so nobody says it by reflex.
    const detail = await openPerson(user, "bob@example.com")
    expect(within(detail).getByText(RESET_HINT)).toBeInTheDocument()
    // Not now: it goes from this screen, and nothing is answered.
    await user.click(within(blocks()[0] as HTMLElement).getByRole("button", { name: "Not now" }))
    await waitFor(() => expect(blocks()).toHaveLength(0))
    expect(letBackIn).not.toHaveBeenCalled()
    // Opened again, it asks again; yes goes through the gate.
    unmount()
    render(<Screen sharing={sharing} onNotice={(t) => notices.push(t)} />)
    await waitFor(() => expect(blocks()).toHaveLength(1))
    await user.click(within(blocks()[0] as HTMLElement).getByRole("button", { name: "Let them back in" }))
    await waitFor(() => expect(letBackIn).toHaveBeenCalledWith("acc-bob", {}))
    await waitFor(() => expect(notices).toContain(letBackInNotice("bob@example.com")))
  })

  it("someone whose keys changed: Accept changes is one press, with no gate and no comparing (D1068)", async () => {
    let changes = [CHANGE]
    const acceptKeys = vi.fn((_account: string, _code?: string) => ((changes = []), Promise.resolve("bob@example.com")))
    const notices: string[] = []
    render(<Screen sharing={fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ key_changes: changes })), acceptKeys })} onNotice={(t) => notices.push(t)} />)
    const user = userEvent.setup()
    await waitFor(() => expect(blocks()).toHaveLength(1))
    expect(blocks()[0]).toHaveTextContent("bob@example.com's keys changed. Accept their changes?")
    expect(blocks()[0]).toHaveTextContent("3 changes in Family wait. Accept if you know they got a new device. Compare codes first")
    expect(screen.queryByRole("dialog")).toBeNull()
    await user.click(screen.getByRole("button", { name: "Accept changes" }))
    expect(acceptKeys).toHaveBeenCalledWith("acc-bob", undefined)
    await waitFor(() => expect(blocks()).toHaveLength(0))
    expect(notices).toContain("bob@example.com's changes are in")
  })

  it("comparing codes first accepts with the code; They don't match accepts nothing", async () => {
    const acceptKeys = vi.fn((_account: string, _code?: string) => Promise.resolve("bob@example.com"))
    const notices: string[] = []
    render(<Screen sharing={fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ key_changes: [CHANGE] })), acceptKeys })} onNotice={(t) => notices.push(t)} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "Compare codes first" }))
    let dialog = await screen.findByRole("dialog", { name: "Compare codes with bob@example.com Optional" })
    await user.click(within(dialog).getByRole("button", { name: "They don't match" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(acceptKeys).not.toHaveBeenCalled()
    expect(notices).toEqual(["Nothing accepted. Ask bob@example.com if they got a new device"])
    await user.click(screen.getByRole("button", { name: "Compare codes first" }))
    dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "They match" }))
    expect(acceptKeys).toHaveBeenCalledWith("acc-bob", CODE)
  })

  it("two resets: one at a time, with which of how many, and both under View all (D1061)", async () => {
    const one = { account_id: "acc-bob", login: "bob@example.com", words: "bob@example.com reset their account. Let them back in?", seen_at: 0 }
    const two = { account_id: "acc-ann", login: "ann@example.com", words: "ann@example.com reset their account. Let them back in?", seen_at: 0 }
    const letBackIn = vi.fn(() => Promise.resolve("ann@example.com"))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ resets: [one, two] })), letBackIn }))
    await waitFor(() => expect(blocks()).toHaveLength(1))
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const block = () => within(blocks()[0] as HTMLElement)
    await waitFor(() => expect(block().getByText("1 of 2 need you")).toBeInTheDocument())
    expect(blocks()[0]).toHaveTextContent("bob@example.com reset their account")
    await user.click(block().getByRole("button", { name: "Next" }))
    expect(blocks()[0]).toHaveTextContent("ann@example.com reset their account")
    expect(block().getByText("2 of 2 need you")).toBeInTheDocument()
    await user.click(block().getByRole("button", { name: "View all" }))
    const all = within(await screen.findByRole("dialog", { name: "Needs you · 2" })).getAllByRole("listitem")
    expect(all).toHaveLength(2)
    await user.click(within(all[1]!).getByRole("button", { name: "Let them back in" }))
    await waitFor(() => expect(letBackIn).toHaveBeenCalledWith("acc-ann", {}))
  })

  it("nobody waiting: no needs-you", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()) }))
    expect(await screen.findByRole("list", { name: "People" })).toBeInTheDocument()
    expect(blocks()).toHaveLength(0)
    expect(screen.queryByRole("list", { name: "Waiting on you" })).not.toBeInTheDocument()
  })

  it("no split: no pause banner", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ paused: null })) }))
    expect(await screen.findByRole("list", { name: "People" })).toBeInTheDocument()
    expect(screen.queryByText(/Sharing is paused/)).not.toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("offline: says so, keeps the lists readable, and each control that needs the server says why it is off", async () => {
    const reset = { account_id: "acc-bob", login: "bob@example.com", words: "bob@example.com reset their account. Let them back in?", seen_at: 0 }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ online: false, resets: [reset] })) }))
    expect(await screen.findByText("You're offline.")).toBeInTheDocument()
    expect(screen.getByText("Sharing needs the server.")).toBeInTheDocument()
    // The list stays.
    expect(within(screen.getByRole("list", { name: "People" })).getByText("bob@example.com")).toBeInTheDocument()
    // A yes that needs the server would fail: no needs-you while offline.
    expect(blocks()).toHaveLength(0)
    const user = userEvent.setup()
    // Look up: off, with its reason tied to the field.
    await user.click(screen.getByRole("button", { name: "Invite someone" }))
    const invite = await screen.findByRole("dialog", { name: "Invite someone" })
    expect(within(invite).getByRole("button", { name: "Look up" })).toBeDisabled()
    expect(within(invite).getByLabelText("Their sign-in")).toHaveAccessibleDescription(expect.stringContaining(OFFLINE_REASON))
    await user.click(within(invite).getByRole("button", { name: "Cancel" }))
    await openTab(user, "Links")
    // Off, and still reachable, each with its reason (#37).
    for (const name of ["Share text", "Ask for secret", "Open"]) {
      const button = await screen.findByRole("button", { name })
      expect(button).toHaveAttribute("aria-disabled", "true")
      expect(button).toHaveAccessibleDescription(OFFLINE_REASON)
    }
  })

  it("offline: a vault's Add, Change and Remove are off with the reason under them", async () => {
    const view: VaultSharingView = {
      vault_id: "v1",
      shared: true,
      kind: "shared",
      right: "manage",
      can_manage: true,
      members: [
        { account_id: "me", login: "me@example.com", right: "manage", right_words: "Manage", owner: true, you: true, verified: true },
        { account_id: "acc-ann", login: "ann@example.com", right: "view", right_words: "View", owner: false, you: false, verified: true },
      ],
      history: [],
      blocked: null,
    }
    const shared: VaultView = { ...personal, sharing: { kind: "shared", right: "manage", owned: true, owner: null, people: 1 } }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ online: false })), vault: () => Promise.resolve(view) }), [shared])
    const user = userEvent.setup()
    const detail = await openVault(user, "Personal")
    for (const name of ["Change", "Remove", "Add"]) {
      const button = await within(detail).findByRole("button", { name })
      expect(button).toHaveAttribute("aria-disabled", "true")
      expect(button).toHaveAccessibleDescription(expect.stringContaining(OFFLINE_REASON))
    }
  })

  it("invites someone, opens them, and compares codes only when asked", async () => {
    const lookup = vi.fn((_login: string) => Promise.resolve({ ...bob, code: CODE }))
    const verify = vi.fn(() => Promise.resolve({ ...bob, verified: true }))
    let contacts: ContactView[] = []
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ contacts })), lookup: (l) => ((contacts = [{ ...bob, code: CODE }]), lookup(l)), verify }))
    const user = userEvent.setup()
    expect(await screen.findByText("Nobody yet.")).toBeInTheDocument()
    await user.click(screen.getAllByRole("button", { name: "Invite someone" })[0]!)
    const invite = await screen.findByRole("dialog", { name: "Invite someone" })
    await user.type(within(invite).getByLabelText("Their sign-in"), "bob@example.com")
    await user.click(within(invite).getByRole("button", { name: "Look up" }))
    expect(lookup).toHaveBeenCalledWith("bob@example.com")
    const person = await screen.findByRole("region", { name: "People: open" })
    expect(screen.queryByRole("dialog", { name: /Compare codes/ })).toBeNull()
    await user.click(within(person).getByRole("button", { name: "Compare codes" }))
    const dialog = await screen.findByRole("dialog", { name: /Compare codes with bob@example.com/ })
    // The same twelve groups both screens show; saying they match is the whole answer.
    expect(within(dialog).getByText(heard("Numbers to compare", CODE))).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "They match" }))
    expect(verify).toHaveBeenCalledWith("acc-bob", CODE)
  })

  it("a person's detail: Share a vault is the one primary, and comparing stands beside it", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()) }))
    const user = userEvent.setup()
    const detail = await openPerson(user, "bob@example.com")
    expect(within(detail).getByText("Not compared")).toBeInTheDocument()
    expect(within(detail).getByRole("heading", { name: "bob@example.com" })).toBeInTheDocument()
    expect(within(detail).getByText(heard("bob@example.com's fingerprint", bob.fingerprint))).toBeInTheDocument()
    const solid = within(detail)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("data-variant") === "default")
    expect(solid.map((b) => b.textContent)).toEqual(["Share a vault"])
    expect(within(detail).getByRole("button", { name: "Compare codes" })).toBeInTheDocument()
    expect(within(detail).getByRole("button", { name: "Check with a phrase" })).toBeInTheDocument()
    expect(within(detail).getByRole("button", { name: "Forget" })).toBeInTheDocument()
  })

  it("a refused comparison says why under the field and verifies nothing", async () => {
    const verify = vi.fn(() => Promise.reject({ code: "refused", message: "the fingerprints don't match; don't share with this account" }))
    const notices: string[] = []
    render(<Screen sharing={fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), verify })} onNotice={(t) => notices.push(t)} />)
    const user = userEvent.setup()
    const detail = await openPerson(user, "bob@example.com")
    await user.click(within(detail).getByRole("button", { name: "Compare codes" }))
    const dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Type theirs" }))
    await user.type(within(dialog).getByLabelText("Their code"), "999")
    await user.click(within(dialog).getByRole("button", { name: "They match" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("the fingerprints don't match")
    expect(within(dialog).getByLabelText("Their code")).toHaveAttribute("aria-invalid", "true")
    expect(notices.some((n) => n.includes("verified"))).toBe(false)
  })

  it("forget asks first, with Cancel focused, and the yes repeats the verb", async () => {
    const forget = vi.fn(() => Promise.resolve())
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), forget }))
    const user = userEvent.setup()
    const detail = await openPerson(user, "bob@example.com")
    await user.click(within(detail).getByRole("button", { name: "Forget" }))
    const question = await screen.findByRole("dialog", { name: "Forget bob@example.com?" })
    await waitFor(() => expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus())
    expect(forget).not.toHaveBeenCalled()
    await user.click(within(question).getByRole("button", { name: "Forget" }))
    await waitFor(() => expect(forget).toHaveBeenCalledWith("acc-bob"))
  })

  it("a manager sees rights and Remove; removing asks and says the key changes", async () => {
    const view: VaultSharingView = {
      vault_id: "v1",
      shared: true,
      kind: "shared",
      right: "manage",
      can_manage: true,
      members: [
        { account_id: "me", login: "me@example.com", right: "manage", right_words: "Manage", owner: true, you: true, verified: true },
        { account_id: "acc-bob", login: "bob@example.com", right: "view", right_words: "View", owner: false, you: false, verified: false },
      ],
      history: [{ at: 1_700_000_000, words: "me@example.com added bob@example.com (view)" }],
      blocked: null,
    }
    const removeMember = vi.fn(() => Promise.resolve({ ...view, members: view.members.slice(0, 1) }))
    const setRight = vi.fn(() => Promise.resolve(view))
    const shared: VaultView = { ...personal, sharing: { kind: "shared", right: "manage", owned: true, owner: null, people: 1 } }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), vault: () => Promise.resolve(view), removeMember, setRight }), [shared])
    const user = userEvent.setup()
    const detail = await openVault(user, "Personal")
    expect(within(detail).getByText("Vault · shared · 2 people")).toBeInTheDocument()
    const members = await within(detail).findByRole("list", { name: "Members" })
    expect(within(members).getByText("Not compared")).toBeInTheDocument()
    // History is shut until asked.
    await user.click(within(detail).getByRole("button", { name: /^History/ }))
    expect(await within(detail).findByText(/added bob@example.com/)).toBeInTheDocument()
    // Change: D187's four rights as RadioRows; a pick applies it.
    await user.click(within(members).getByRole("button", { name: "Change" }))
    const picker = await screen.findByRole("dialog", { name: "What can bob@example.com do?" })
    expect(within(picker).getByRole("radio", { name: "Edit" })).toHaveAccessibleDescription("see, fill and change items")
    await user.click(within(picker).getByRole("radio", { name: "Edit" }))
    await waitFor(() => expect(setRight).toHaveBeenCalledWith("v1", "acc-bob", "edit"))
    // Remove is a text button; the red is in the Question.
    const remove = within(members).getByRole("button", { name: "Remove" })
    expect(remove).toHaveAttribute("data-variant", "ghost")
    await user.click(remove)
    const confirm = await screen.findByRole("dialog", { name: "Remove bob@example.com?" })
    expect(confirm).toHaveTextContent(/moves to a new key/)
    await user.click(within(confirm).getByRole("button", { name: "Remove and change key" }))
    await waitFor(() => expect(removeMember).toHaveBeenCalledWith("v1", "acc-bob"))
  })

  it("a member who can only view sees who has it and no controls", async () => {
    const view: VaultSharingView = {
      vault_id: "v2",
      shared: true,
      kind: "shared",
      right: "view",
      can_manage: false,
      members: [
        { account_id: "acc-ann", login: "ann@example.com", right: "manage", right_words: "Manage", owner: true, you: false, verified: true },
        { account_id: "me", login: "me@example.com", right: "view", right_words: "View", owner: false, you: true, verified: true },
      ],
      history: [],
      blocked: null,
    }
    const theirs: VaultView = { ...personal, id: "v2", name: "Ann's", primary: false, sharing: { kind: "shared", right: "view", owned: false, owner: "ann@example.com", people: 2 } }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), vault: () => Promise.resolve(view) }), [theirs])
    const user = userEvent.setup()
    const detail = await openVault(user, "Ann's")
    expect(await within(detail).findByText("ann@example.com")).toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Remove" })).not.toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Change" })).not.toBeInTheDocument()
    expect(within(detail).queryByRole("combobox")).not.toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Add" })).not.toBeInTheDocument()
  })

  it("during a split, a held vault says new members wait, in the core's words, and hides its controls (D572, D573)", async () => {
    const held = "New members wait until the server's log matches its mirrors again."
    const view: VaultSharingView = {
      vault_id: "v1",
      shared: true,
      kind: "shared",
      right: "manage",
      can_manage: true,
      members: [
        { account_id: "me", login: "me@example.com", right: "manage", right_words: "Manage", owner: true, you: true, verified: true },
        { account_id: "acc-ann", login: "ann@example.com", right: "view", right_words: "View", owner: false, you: false, verified: true },
      ],
      history: [],
      blocked: null,
      held,
    }
    const shared: VaultView = { ...personal, sharing: { kind: "shared", right: "manage", owned: true, owner: null, people: 1 } }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), vault: () => Promise.resolve(view) }), [shared])
    const user = userEvent.setup()
    const detail = await openVault(user, "Personal")
    expect((await within(detail).findByText(held)).closest("[role=status]")).not.toBeNull()
    expect(within(detail).getByText("ann@example.com")).toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Change" })).not.toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Remove" })).not.toBeInTheDocument()
    expect(within(detail).queryByRole("form", { name: "Add someone" })).not.toBeInTheDocument()
  })

  it("a vault with a protected item says why it can't be shared and offers no Add", async () => {
    const view: VaultSharingView = { vault_id: "v1", shared: false, kind: "shared", right: "manage", can_manage: true, members: [], history: [], blocked: "Move the protected items out first." }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), vault: () => Promise.resolve(view) }))
    const user = userEvent.setup()
    const detail = await openVault(user, "Personal")
    expect(await within(detail).findByText("Move the protected items out first.")).toBeInTheDocument()
    expect(within(detail).queryByRole("button", { name: "Add" })).not.toBeInTheDocument()
  })

  it("a vault that is yours alone: Only you, and Add someone through the gate with View by default", async () => {
    const view: VaultSharingView = { vault_id: "v1", shared: false, kind: "shared", right: "manage", can_manage: true, members: [], history: [], blocked: null }
    const shareVault = vi.fn(() => Promise.resolve({ ...view, shared: true }))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), vault: () => Promise.resolve(view), shareVault }))
    const user = userEvent.setup()
    const detail = await openVault(user, "Personal")
    expect(await within(detail).findByText("Only you.")).toBeInTheDocument()
    expect(within(detail).getByLabelText("They can")).toHaveValue("view")
    await user.click(within(detail).getByRole("button", { name: "Add" }))
    await waitFor(() => expect(shareVault).toHaveBeenCalledWith("v1", "bob@example.com", "view", {}))
  })

  it("makes a text share link in a Form, shows it once with COPY LINK as the one primary, and copies it on the shell's clipboard path", async () => {
    const link = "https://sync.example/s/abc#key"
    const sendText = vi.fn(() => Promise.resolve(new TextEncoder().encode(link)))
    const copyLink = vi.fn(() => Promise.resolve({ copy: 3, clears_in_secs: 30 }))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), sendText, copyLink }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    await user.click(await screen.findByRole("button", { name: "Share text" }))
    const dialog = await screen.findByRole("dialog", { name: "Share text" })
    await user.type(within(dialog).getByLabelText("What it is (they see this)"), "Door code")
    await user.type(within(dialog).getByLabelText("The text"), "4321")
    await user.click(within(dialog).getByRole("button", { name: "Create link" }))
    // Shown once: the whole link is the line's text, cut in the middle on screen.
    expect(await within(dialog).findByTestId("new-link")).toHaveTextContent(link)
    // Title, the text as bytes, 7 days, once, no password.
    expect(sendText).toHaveBeenCalledWith("Door code", expect.any(Array), 7, 1, null)
    expect(within(dialog).queryByRole("button", { name: "Create link" })).not.toBeInTheDocument()
    expect(within(dialog).getByText("Send it in a way you trust. It isn't shown again after you close this.")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Copy link" }))
    expect(copyLink).toHaveBeenCalledWith(Array.from(new TextEncoder().encode(link)), 30)
    expect(await within(dialog).findByText("Copied. The clipboard clears in 30 seconds.")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Done" }))
    // Closed, the link is gone: it is never shown again.
    await waitFor(() => expect(screen.queryByTestId("new-link")).not.toBeInTheDocument())
    await user.click(screen.getByRole("button", { name: "Share text" }))
    expect(within(await screen.findByRole("dialog", { name: "Share text" })).queryByTestId("new-link")).not.toBeInTheDocument()
  })

  it("the link's seconds come from the copy's own clears_in_secs", async () => {
    const link = "https://sync.example/r/xyz#pin"
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), createRequest: () => Promise.resolve(new TextEncoder().encode(link)), copyLink: () => Promise.resolve({ copy: 4, clears_in_secs: 12 }) }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    await user.click(await screen.findByRole("button", { name: "Ask for secret" }))
    const dialog = await screen.findByRole("dialog", { name: "Ask for a secret" })
    await user.type(within(dialog).getByLabelText("What you're asking for (they see this)"), "The Wi-Fi password")
    await user.click(within(dialog).getByRole("button", { name: "Create link" }))
    expect(await within(dialog).findByText("Send it to them. It works once, until it expires.")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Copy link" }))
    expect(await within(dialog).findByText("Copied. The clipboard clears in 12 seconds.")).toBeInTheDocument()
  })

  it("lists the links and requests made here, in rows, and deleting one asks first", async () => {
    const day = 86_400
    const sends = [{ send_id: "s1", created_at: 1_790_000_000, expires_at: 1_790_000_000 + 7 * day, max_views: 3, views: 1, password: true }]
    const requests = [{ request_id: "r1", created_at: 1_790_000_000, expires_at: 1_790_000_000 + 7 * day, answered_at: null }]
    const deleteSend = vi.fn(() => Promise.resolve())
    mount(fakeSharing({ overview: () => Promise.resolve(overview()), sends: () => Promise.resolve(sends), requests: () => Promise.resolve(requests), deleteSend }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    const links = await screen.findByRole("list", { name: "Share links" })
    expect(within(links).getByText(/opened 1 of 3 · password/)).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Requests" })).getByText(/^waiting · expires/)).toBeInTheDocument()
    await user.click(within(links).getByRole("button", { name: "Delete" }))
    const question = await screen.findByRole("dialog", { name: "Delete this link?" })
    // Asking deletes nothing.
    expect(deleteSend).not.toHaveBeenCalled()
    await user.click(within(question).getByRole("button", { name: "Delete" }))
    await waitFor(() => expect(deleteSend).toHaveBeenCalledWith("s1"))
  })

  it("no links yet: an Empty State under the field", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()) }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    expect(await screen.findByText("No links yet.")).toBeInTheDocument()
  })

  it("opens a share link someone sent in the one field: the detail draws plain values, secrets masked until asked", async () => {
    const openSend = vi.fn(() =>
      Promise.resolve({
        kind: "item" as const,
        title: "Router",
        values: [
          { label: "username", secret: false },
          { label: "password", secret: true },
        ],
        file: null,
      }),
    )
    const openedValue = vi.fn((i: number) => Promise.resolve(new TextEncoder().encode(i === 0 ? "admin" : "hunter2")))
    const saveOpened = vi.fn(() => Promise.resolve("n1"))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), openSend, openedValue, saveOpened }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    await user.type(await screen.findByLabelText("Paste a share link or a request link"), "https://sync.example/s/abc#key")
    await user.type(screen.getByLabelText("Its password, if it has one"), "pw")
    await user.click(screen.getByRole("button", { name: "Open" }))
    expect(openSend).toHaveBeenCalledWith(Array.from(new TextEncoder().encode("https://sync.example/s/abc#key")), Array.from(new TextEncoder().encode("pw")))
    const panel = await screen.findByRole("region", { name: "Opened: Router" })
    expect(within(panel).getByText("Opened · shared with you")).toBeInTheDocument()
    expect(await within(panel).findByText("admin")).toBeInTheDocument()
    expect(within(panel).queryByText("hunter2")).not.toBeInTheDocument()
    expect(openedValue).not.toHaveBeenCalledWith(1)
    expect(within(panel).getByText("Kept here until you open another link or lock.")).toBeInTheDocument()
    await user.click(within(panel).getByRole("button", { name: "Keep in my vault" }))
    expect(await within(panel).findByText("Kept in your vault.")).toBeInTheDocument()
    expect(within(panel).queryByRole("button", { name: "Keep in my vault" })).not.toBeInTheDocument()
  })

  it("a link that will not open says why under the field, in the core's words", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), openSend: () => Promise.reject(new Error("This link has expired.")) }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    const field = await screen.findByLabelText("Paste a share link or a request link")
    await user.type(field, "https://sync.example/s/old#k")
    await user.click(screen.getByRole("button", { name: "Open" }))
    await waitFor(() => expect(field).toHaveAccessibleDescription(expect.stringContaining("This link has expired.")))
  })

  it("a request link pasted in the same field opens the answer Form, which sends the secret once", async () => {
    const requestLabel = vi.fn(() => Promise.resolve("The Wi-Fi password"))
    const answerRequest = vi.fn(() => Promise.resolve())
    const openSend = vi.fn()
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), requestLabel, answerRequest, openSend }))
    const user = userEvent.setup()
    await openTab(user, "Links")
    await user.type(await screen.findByLabelText("Paste a share link or a request link"), "https://sync.example/r/xyz#pin")
    await user.click(screen.getByRole("button", { name: "Open" }))
    const dialog = await screen.findByRole("dialog", { name: "Answer a request" })
    expect(within(dialog).getByText("They asked for: The Wi-Fi password")).toBeInTheDocument()
    expect(openSend).not.toHaveBeenCalled()
    await user.type(within(dialog).getByLabelText("The secret"), "s3cret")
    await user.click(within(dialog).getByRole("button", { name: "Send it" }))
    await waitFor(() => expect(answerRequest).toHaveBeenCalled())
    const [sentLink, , sentSecret] = (answerRequest.mock.calls as unknown as Array<[number[], string, number[]]>)[0] ?? [[], "", [1]]
    expect(sentLink).toEqual(Array.from(new TextEncoder().encode("https://sync.example/r/xyz#pin")))
    // The typed secret's bytes are wiped once the call is made.
    expect(sentSecret.every((b) => b === 0)).toBe(true)
  })

  it("someone asked for your vaults: needs-you row 4 stops it at once with no gate, from the list or their page", async () => {
    const asked = grant({ state: "requested", vaults: ["Personal", "Family"], release_at: 1_900_000_000 })
    const emergencyStep = vi.fn(() => Promise.resolve([grant({ state: "accepted" })]))
    const gate = vi.fn()
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ emergency: [asked], waiting_on_you: 1 })), emergencyStep, letBackIn: gate }))
    const user = userEvent.setup()
    await screen.findByRole("region", { name: /^Opens / })
    expect(screen.getByText("bob@example.com asked to open your vaults")).toBeInTheDocument()
    expect(blocks()).toHaveLength(1)
    expect(screen.getByText(/^Personal and Family open to them on .* at \d\d:\d\d, unless you stop it\.$/)).toBeInTheDocument()
    // Their own page keeps the block.
    await openTab(user, "Emergency")
    await user.click(screen.getByRole("button", { name: /^bob@example.com/ }))
    await screen.findByRole("region", { name: "Emergency: open" })
    const here = screen.getByRole("region", { name: /^Opens / })
    await user.click(within(here).getByRole("button", { name: "Stop it" }))
    expect(emergencyStep).toHaveBeenCalledWith("g1", "stop")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(gate).not.toHaveBeenCalled()
    await waitFor(() => expect(blocks()).toHaveLength(0))
  })

  it("someone you added: Remove asks first, and says what to change once they opened your vaults", async () => {
    const released = grant({
      state: "released",
      vaults: ["Personal"],
      history: [
        { at: 1_780_000_000, words: "You added bob@example.com" },
        { at: 1_790_000_000, words: "The time ran out and the vaults opened" },
      ],
    })
    const emergencyStep = vi.fn(() => Promise.resolve([grant({ state: "revoked" })]))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ emergency: [released] })), emergencyStep }))
    const user = userEvent.setup()
    await openTab(user, "Emergency")
    await user.click(await screen.findByRole("button", { name: /^bob@example.com.*Opened your vaults/ }))
    const detail = await screen.findByRole("region", { name: "Emergency: open" })
    // The newest first.
    const happened = within(detail).getByRole("region", { name: "What happened" })
    expect(happened.textContent).toMatch(/opened.*You added/)
    await user.click(within(detail).getByRole("button", { name: "Remove" }))
    const question = await screen.findByRole("dialog", { name: "Remove bob@example.com?" })
    expect(within(question).getByText(/They already opened your vaults\./)).toBeInTheDocument()
    expect(emergencyStep).not.toHaveBeenCalled()
    await user.click(within(question).getByRole("button", { name: "Remove" }))
    await waitFor(() => expect(emergencyStep).toHaveBeenCalledWith("g1", "revoke"))
    // Over, so they leave the list.
    await screen.findByRole("button", { name: "Add someone" })
    expect(screen.queryByRole("button", { name: /^bob@example.com/ })).not.toBeInTheDocument()
  })

  it("someone else's vaults: accept in the row, ask, take it back, and open them once the time ran out", async () => {
    const theirs = (state: EmergencyView["state"]) => grant({ grant_id: "g2", mine: false, other: "alice@example.com", state, wait_days: 14, vaults: [], release_at: state === "requested" ? 1_900_000_000 : null })
    const next = { accept: "accepted", request: "requested", withdraw: "accepted" } as const
    const emergencyStep = vi.fn((_: string, action: string) => Promise.resolve([theirs(next[action as keyof typeof next])]))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ emergency: [theirs("invited")] })), emergencyStep }))
    const user = userEvent.setup()
    await openTab(user, "Emergency")
    await user.click(await screen.findByRole("button", { name: "Accept alice@example.com" }))
    expect(emergencyStep).toHaveBeenLastCalledWith("g2", "accept")
    await user.click(await screen.findByRole("button", { name: /^alice@example.com.*They get 14 days to stop it/ }))
    const dialog = await screen.findByRole("dialog", { name: "alice@example.com's vaults" })
    await user.click(within(dialog).getByRole("button", { name: "Ask for access" }))
    expect(emergencyStep).toHaveBeenLastCalledWith("g2", "request")
    expect(await within(dialog).findByText(/^Opens .* at \d\d:\d\d$/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Take it back" }))
    expect(emergencyStep).toHaveBeenLastCalledWith("g2", "withdraw")
    expect(await within(dialog).findByRole("button", { name: "Ask for access" })).toBeInTheDocument()
  })

  it("says when someone's vaults can be opened, and lists them with their items once they are", async () => {
    const ready = grant({ grant_id: "g2", mine: false, other: "alice@example.com", state: "ready", vaults: [] })
    let now: EmergencyView[] = [ready]
    const emergencyOpen = vi.fn(() => Promise.resolve((now = [{ ...ready, state: "released" as const }])))
    const hers: VaultView = { ...personal, id: "v9", name: "Alice's", primary: false, items: 9, sharing: { kind: "emergency", right: "view", owned: false, owner: "alice@example.com", people: 2 } }
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ emergency: now })), emergencyOpen }), [personal, hers])
    const user = userEvent.setup()
    const block = await screen.findByRole("region", { name: "Emergency access" })
    expect(within(block).getByText("You can open alice@example.com's vaults")).toBeInTheDocument()
    await user.click(within(block).getByRole("button", { name: "Review" }))
    await user.click(await screen.findByRole("button", { name: "Open their vaults" }))
    expect(emergencyOpen).toHaveBeenCalledWith("g2")
    const dialog = await screen.findByRole("dialog", { name: "alice@example.com's vaults are open" })
    expect(within(dialog).getByText("9 items")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Open Alice's" })).toBeInTheDocument()
    expect(within(dialog).queryByText("Personal")).not.toBeInTheDocument()
  })

  it("with nobody on Sharing yet, adding a contact starts with an invite", async () => {
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ contacts: [] })) }))
    const user = userEvent.setup()
    await openTab(user, "Emergency")
    await user.click(await screen.findByRole("button", { name: "Add someone" }))
    await user.click(within(await screen.findByRole("dialog", { name: "Add an emergency contact" })).getByRole("button", { name: "Invite someone" }))
    expect(await screen.findByRole("dialog", { name: "Invite someone" })).toBeInTheDocument()
  })

  it("compares codes before asking someone who was never compared, and that isn't optional", async () => {
    const order: string[] = []
    const verify = vi.fn(() => (order.push("verify"), Promise.resolve({ ...bob, verified: true })))
    const addEmergency = vi.fn(() => (order.push("add"), Promise.resolve([grant({})])))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview()), verify, addEmergency }))
    const user = userEvent.setup()
    await openTab(user, "Emergency")
    await user.click(await screen.findByRole("button", { name: "Add someone" }))
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ask them" }))
    const compare = await screen.findByRole("dialog", { name: "Compare codes with bob@example.com" })
    expect(addEmergency).not.toHaveBeenCalled()
    await user.click(within(compare).getByRole("button", { name: "They match" }))
    await waitFor(() => expect(addEmergency).toHaveBeenCalledWith("bob@example.com", 7, ["v1"], {}))
    expect(verify).toHaveBeenCalledWith("acc-bob", CODE)
    expect(order).toEqual(["verify", "add"])
  })

  it("asks a compared person through the gate with the time and vaults picked, and says so when none is", async () => {
    const addEmergency = vi.fn(() => Promise.resolve([grant({})]))
    mount(fakeSharing({ ...empty, overview: () => Promise.resolve(overview({ contacts: [{ ...bob, verified: true }] })), addEmergency }))
    const user = userEvent.setup()
    await openTab(user, "Emergency")
    await user.click(await screen.findByRole("button", { name: "Add someone" }))
    const dialog = await screen.findByRole("dialog", { name: "Add an emergency contact" })
    await user.selectOptions(within(dialog).getByLabelText("Time to stop it"), "14")
    await user.click(within(dialog).getByRole("checkbox", { name: "Personal" }))
    await user.click(within(dialog).getByRole("button", { name: "Ask them" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Pick at least one vault.")
    expect(addEmergency).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole("checkbox", { name: "Personal" }))
    await user.click(within(dialog).getByRole("button", { name: "Ask them" }))
    await waitFor(() => expect(addEmergency).toHaveBeenCalledWith("bob@example.com", 14, ["v1"], {}))
  })
})

describe("emergency access, in words (D1072)", () => {
  it("lists what stands, and someone who said no until they are asked again", () => {
    const ids = (gs: EmergencyView[]) => shownGrants(gs, true).map((g) => g.grant_id)
    const no = grant({ grant_id: "a", state: "declined" })
    expect(ids([no, grant({ grant_id: "b", state: "revoked" })])).toEqual(["a"])
    expect(ids([no, grant({ grant_id: "b", state: "invited" })])).toEqual(["b"])
    expect(ids([no, grant({ grant_id: "b", state: "declined" })])).toEqual(["b"])
    expect(shownGrants([grant({ mine: false, state: "declined" })], false)).toEqual([])
  })
  it("can still stop it after the time ran out, until they open", () => {
    expect(asksForYours(grant({ state: "ready" }))).toBe(true)
    expect(requestWords(grant({ state: "ready" })).hint).toBe("The 7 days ran out. You can still stop it.")
    expect(asksForYours(grant({ state: "released" }))).toBe(false)
  })
  it("names vaults and counts the protected items that stay out", () => {
    expect(vaultNames(["Personal", "Family", "Work"])).toBe("Personal, Family and Work")
    expect(stayOutLine(0, 0)).toBeNull()
    expect(stayOutLine(2, 0)).toBe("2 protected items stay out")
    expect(stayOutLine(2, 1)).toBe("1 protected item stays out")
    expect(stayOutLine(2, 2)).toBe("2 protected items are included")
  })
})
