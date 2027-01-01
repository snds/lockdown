// Lockdown's menu and save prompt, inside the page but in the extension's
// own origin: the page cannot read this document or style it. Before a
// click counts, the frame must be what the person sees: on Chromium,
// IntersectionObserver v2 (`trackVisibility`) reports whether anything
// covers, fades or transforms this frame; elsewhere the content script's
// measurement of the frame's host stands in (docs/plan/16-browser-extension.md §6).

import type { PickWhat } from "../shared/messages"
import { letterOf, tintOf } from "../shared/tile"
import type { LinkState, LoginCandidate, MenuData, PasskeyOption, PickAnswer, SaveOffer, SearchItem, SheetData, WalletEntry } from "../shared/protocol"

const [mode, nonce] = location.hash.slice(1).split(":")
const root = document.getElementById("app") as HTMLElement

/** `true` / `false` from IntersectionObserver v2; `null` where the browser
 *  has no such signal. */
let visible: boolean | null = null
let shownAt = Date.now()
/** A click this soon after the menu appeared is not a deliberate one
 *  (a page can open the menu under a pointer that is already moving). */
const SETTLE_MS = 400

try {
  const io = new IntersectionObserver(
    (entries) => {
      const e = entries[entries.length - 1] as IntersectionObserverEntry & { isVisible?: boolean }
      if (typeof e.isVisible === "boolean") {
        if (e.isVisible && visible !== true) shownAt = Date.now()
        visible = e.isVisible
      }
    },
    { threshold: [1.0], trackVisibility: true, delay: 100 } as IntersectionObserverInit,
  )
  io.observe(document.body)
} catch {
  visible = null
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** Two heights only, so the page learns no more from the frame's size than
 *  "something to offer" or "a message". */
function heightFor(list: boolean): number {
  return mode === "passkey" ? (list ? 260 : 150) : list ? 232 : mode === "prompt" ? 150 : 64
}

function size(list: boolean) {
  window.parent.postMessage({ lockdown: "height", px: heightFor(list) }, "*")
}

function send<T>(msg: Record<string, unknown>): Promise<T> {
  return chrome.runtime.sendMessage({ ...msg, nonce }) as Promise<T>
}

function close() {
  void send({ t: mode === "passkey" ? "pk_sheet_cancel" : "menu_close" })
}

/** The registrable domain of the host the frame was opened for, from the background (Public Suffix List). */
let knownSite: { host: string; site: string } | null = null

/** What of `host` stays whole: its registrable domain, as the background worked it out. */
export function keptPart(host: string, site: string | undefined): string {
  // A port stays with the domain it follows.
  const colon = host.lastIndexOf(":")
  const name = colon > 0 && !host.includes("]") ? host.slice(0, colon) : host
  const port = host.slice(name.length)
  if (site && (name === site || name.endsWith(`.${site}`))) return site + port
  // No list answer (an IP address, a single label): nothing is cut.
  return host
}

/** The host in two parts (ui.css): the subdomains give way from the left and
 *  the registrable domain always stays whole (Lockdown 26). A look-alike
 *  differs in the domain, so a cut never splits it, as browsers keep it. */
function hostLine(host: string): HTMLElement {
  const line = el("span", "host")
  if (!host) return line
  line.title = host
  const keep = keptPart(host, knownSite?.host === host ? knownSite.site : undefined)
  const start = el("span", "host-start")
  start.append(el("span", undefined, host.slice(0, host.length - keep.length)))
  line.append(start, el("span", "host-end", keep))
  return line
}

/** The close glyph: two strokes in the ink, drawn without loading anything. */
function closeGlyph(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(ns, "path")
  path.setAttribute("d", "M4 4l8 8M12 4l-8 8")
  path.setAttribute("stroke", "currentColor")
  path.setAttribute("stroke-width", "1.5")
  path.setAttribute("fill", "none")
  svg.append(path)
  return svg
}

function header(host: string): HTMLElement {
  const h = el("div", "head")
  const mark = el("span", "mark")
  mark.append(glyph("lock"))
  mark.setAttribute("aria-hidden", "true")
  // The frame's one page heading (design review R18), drawn as the brand it was.
  h.append(mark, el("h1", "brand", "Lockdown"), hostLine(host))
  const x = el("button", "close")
  x.append(closeGlyph())
  x.setAttribute("aria-label", "Close")
  x.addEventListener("click", close)
  h.append(x)
  return h
}

/**
 * A stop's words. A refusal or a cover is led by "Stop:" (brief B2), as the
 * look-alike stop already is; a plain fact that something didn't happen is
 * not (Lockdown 26): "Stop:" on a fact dulls the real stops.
 */
function stopWords(p: HTMLElement, text: string, lead = true) {
  const rest = text.replace(/^Stop:\s*/, "")
  if (!lead) {
    p.textContent = rest
    return
  }
  p.append(el("strong", "stop-word", "Stop:"), document.createTextNode(` ${rest}`))
}

/**
 * A message in the frame. `stop`: a refusal or a cover, led by "Stop:".
 * `fact`: something didn't happen (an error, a request that closed), drawn
 * as a stop is, without the word.
 */
function message(host: string, text: string, tone: "plain" | "stop" | "fact" = "plain") {
  root.replaceChildren(header(host))
  const hard = tone !== "plain"
  const p = el("p", hard ? "msg stop" : "msg", hard ? undefined : text)
  if (hard) stopWords(p, text, tone === "stop")
  p.setAttribute("role", hard ? "alert" : "status")
  root.append(p)
  // Sized to its words within the two heights (design review R3): a stop
  // always takes the larger one and wraps inside it, so its sentence is
  // never cut; a plain message takes it only when its words need it.
  size(hard || root.scrollHeight > heightFor(false))
}

/** The app's refusal, led by "Stop:"; with none, what went wrong as a fact. */
function refusedOr(host: string, refuse: string | undefined, fact: string) {
  if (refuse) message(host, refuse, "stop")
  else message(host, fact, "fact")
}

function deliberate(e: MouseEvent | KeyboardEvent): boolean {
  return e.isTrusted && visible !== false && Date.now() - shownAt >= SETTLE_MS
}

/** Buttons stay disabled until the frame has been on screen, uncovered, for
 *  a moment, and go disabled again whenever something covers it. While a
 *  button waits out that moment it says it is about to work (design review
 *  R17): `data-arming` draws an underline that fills over what is left of
 *  the 400 ms (static under reduced motion, ui.css), and the button keeps
 *  its full colours; covered, it looks disabled; armed, plainly enabled. */
function arm() {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button:not(.close)"))
  const update = () => {
    const waited = Date.now() - shownAt
    const covered = visible === false
    const ready = !covered && waited >= SETTLE_MS
    for (const b of buttons) {
      if (b.dataset.busy === "1") continue
      b.disabled = !ready
      cue(b, !ready && !covered, waited)
    }
    return ready
  }
  if (!update()) {
    const t = setInterval(() => {
      if (!root.contains(buttons[0] ?? null)) clearInterval(t)
      else update()
    }, 100)
  }
}

/** Starts, restarts or ends a button's arming cue. A cue starts part way
 *  through when the wait began before the button was drawn, and starts
 *  again from empty when the wait does (the frame was covered meanwhile). */
function cue(b: HTMLButtonElement, arming: boolean, waited: number) {
  if (!arming) {
    delete b.dataset.arming
    return
  }
  const since = String(shownAt)
  if (b.dataset.arming === since) return
  delete b.dataset.arming
  void b.offsetWidth
  b.style.setProperty("--ld-arm-at", `-${Math.max(0, Math.min(waited, SETTLE_MS))}ms`)
  b.dataset.arming = since
}

async function pick(data: MenuData, itemId: string, what: PickWhat, field: string | null, confirmed: boolean, picked?: Picked, otherSite = false) {
  if (visible === false) {
    message(data.host, "Something on the page covers Lockdown's menu. Close it, then try again.", "stop")
    return
  }
  const answer = await send<PickAnswer & { error?: string }>({ t: "menu_pick", item_id: itemId, what, field, confirmed, other_site: otherSite, frame_visible: visible })
  await answered(data, itemId, what, field, answer, picked, otherSite)
}

/** What the app said to a pick: done, a question, or why not. */
async function answered(data: MenuData, itemId: string, what: PickWhat, field: string | null, answer: (PickAnswer & { error?: string }) | undefined, picked?: Picked, otherSite = false) {
  if (answer?.done) return
  if (answer?.other_site) return renderOtherSite(data, itemId, what, field, answer.other_site, picked)
  if (answer?.confirm) {
    root.replaceChildren(header(data.host))
    const p = el("p", "msg ask", answer.confirm)
    p.setAttribute("role", "status")
    const row = el("div", "actions")
    const go = el("button", "primary", what === "card" ? "Fill card" : what === "code" ? "Fill code" : what === "passkey" ? "Sign in" : "Fill")
    go.addEventListener("click", (e) => {
      if (deliberate(e)) void pick(data, itemId, what, field, true, picked, otherSite)
    })
    const no = el("button", "secondary", "Cancel")
    no.addEventListener("click", close)
    row.append(go, no)
    root.append(p, row)
    size(true)
    shownAt = Date.now()
    arm()
    go.focus()
    return
  }
  refusedOr(data.host, answer?.refuse, answer?.error ?? "Lockdown didn't fill.")
}

/** A strong password for a new-password field, made in the app on this
 *  pick (never before) and written into the field by the content script. */
async function suggestPick(data: MenuData) {
  if (visible === false) {
    message(data.host, "Something on the page covers Lockdown's menu. Close it, then try again.", "stop")
    return
  }
  const answer = await send<PickAnswer & { error?: string }>({ t: "menu_suggest", frame_visible: visible })
  if (answer?.done) return
  refusedOr(data.host, answer?.refuse, answer?.error ?? "Lockdown didn't fill.")
}

/** The login a question is about, as its row showed it. */
interface Picked {
  title: string
  sub: string
}

/**
 * A login saved for another site (G12): what it is saved for, then the
 * person's choice. Fill once changes nothing; Allow this site adds the
 * address to the login. Neither is the bronze button: nothing here is the
 * expected next step.
 */
function renderOtherSite(data: MenuData, itemId: string, what: PickWhat, field: string | null, other: { reason: string; allow: boolean }, picked?: Picked) {
  const card = el("div", "other")
  if (picked) {
    const head = el("div", "item still")
    const words = el("span", "words")
    words.append(el("span", "title", picked.title || "Untitled"))
    if (picked.sub) words.append(el("span", "sub", picked.sub))
    head.append(tile(picked.title), words)
    card.append(head)
  }
  const note = el("p", "note")
  note.setAttribute("role", "status")
  note.append(glyph("warning"), el("span", undefined, other.reason))
  const actions = el("div", "actions")
  const once = el("button", "secondary", "Fill once")
  once.addEventListener("click", (e) => {
    if (deliberate(e)) void pick(data, itemId, what, field, false, picked, true)
  })
  actions.append(once)
  if (other.allow) {
    const allow = el("button", "secondary", "Allow this site")
    allow.addEventListener("click", async (e) => {
      if (!deliberate(e)) return
      const answer = await send<PickAnswer & { error?: string }>({ t: "menu_allow", item_id: itemId, what, frame_visible: visible })
      await answered(data, itemId, what, field, answer, picked)
    })
    actions.append(allow)
  }
  card.append(note, actions)
  root.replaceChildren(header(data.host), card)
  size(true)
  shownAt = Date.now()
  arm()
  once.focus()
}

/**
 * No login is saved for this site: a search of all of them (G12). The menu
 * is the field alone until something is typed, and lists nothing on its
 * own, so an unknown page never puts a login one press away.
 */
function renderSearch(data: MenuData) {
  const bar = el("div", "search")
  bar.append(glyph("search"))
  const input = el("input")
  input.type = "search"
  input.placeholder = "Search logins"
  input.setAttribute("aria-label", "Search logins")
  input.autocomplete = "off"
  input.spellcheck = false
  bar.append(input)
  const status = el("p", "sr-only", "No saved logins for this site.")
  status.setAttribute("role", "status")
  const found = el("div", "found")
  root.replaceChildren(bar, status, found)
  size(false)
  let turn = 0
  let wait: ReturnType<typeof setTimeout> | undefined
  const look = async () => {
    const mine = ++turn
    const query = input.value
    if (!query.trim()) {
      found.replaceChildren()
      status.textContent = "No saved logins for this site."
      return size(false)
    }
    const r = await send<{ items?: SearchItem[]; error?: string }>({ t: "menu_search", query })
    // An older search that answers late never replaces a newer one.
    if (mine !== turn) return
    const items = r?.items ?? []
    const what = data.kind
    if (items.length === 0) {
      const none = r?.error ?? "No logins match."
      found.replaceChildren(el("p", "msg", none))
      status.textContent = none
    } else {
      const rows = items.map((i) => {
        const sub = i.crown_jewel ? "Protected" : i.username || i.host
        return row(i.title, sub, (e) => {
          if (deliberate(e)) void pick(data, i.item_id, what, null, false, { title: i.title, sub })
        })
      })
      found.replaceChildren(choices("Logins found", rows))
      status.textContent = items.length === 1 ? "1 login" : `${items.length} logins`
    }
    // What is under the pointer just changed: a press counts after a moment.
    shownAt = Date.now()
    size(true)
    arm()
  }
  input.addEventListener("input", () => {
    clearTimeout(wait)
    wait = setTimeout(() => void look(), 120)
  })
  input.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "Enter") return
    const first = found.querySelector<HTMLButtonElement>("button.item:not(:disabled)")
    if (!first) return
    e.preventDefault()
    first.focus()
  })
}

/** Unicron's glyphs (Material Symbols Rounded), as paths: a frame loads no font and no sheet of icons. */
const GLYPHS = {
  lock: "M220-80q-24.75 0-42.37-17.63Q160-115.25 160-140v-434q0-24.75 17.63-42.38Q195.25-634 220-634h70v-96q0-78.85 55.61-134.42Q401.21-920 480.11-920q78.89 0 134.39 55.58Q670-808.85 670-730v96h70q24.75 0 42.38 17.62Q800-598.75 800-574v434q0 24.75-17.62 42.37Q764.75-80 740-80H220Zm0-60h520v-434H220v434Zm314.5-162.03Q557-324.06 557-355q0-30-22.67-54.5t-54.5-24.5q-31.83 0-54.33 24.5t-22.5 55q0 30.5 22.67 52.5t54.5 22q31.83 0 54.33-22.03ZM350-634h260v-96q0-54.17-37.88-92.08-37.88-37.92-92-37.92T388-822.08q-38 37.91-38 92.08v96ZM220-140v-434 434Z",
  passkey: "M481-779q108 0 203.5 46T843-601q3 5 2.5 8t-3.5 6q-3 3-7.5 3t-8.5-5q-59-82-150.5-126T481-759q-103 0-193 44.5T138-589q-4 5-7.5 6t-7.5-1q-4-2-4-6.5t2-8.5q62-86 157-133t203-47Zm0 96q136 0 233.5 90T812-371q0 46-34 78t-82 32q-49 0-84-32t-35-78q0-39-28.5-65T481-462q-39 0-68 26t-29 65q0 104 63 173.5T604-100q6 2 7.5 5t.5 7q-1 5-4 7t-8 0q-103-26-169.5-103T364-371q0-47 34.5-79t82.5-32q48 0 82.5 32t34.5 79q0 38 29.5 64t68.5 26q38 0 66.5-26t28.5-64q0-123-91.5-206T481-660q-127 0-218.5 83T171-371q0 24 5.5 62.5T200-221q2 5 0 7.5t-5 4.5q-4 2-8.5 1t-6.5-6q-13-38-20.5-77.5T152-371q0-129 98-220.5T481-683Zm0-197q65 0 127.5 16T728-819q5 2 5.5 6t-1.5 7q-2 3-5.5 5t-8.5 0q-55-27-115-42.5T481-859q-62 0-121 14.5T247-801q-5 2-7.5.5T235-805q-2-2-2-6t3-6q57-31 119.5-47T481-880Zm0 298q92 0 158.5 61T706-371q0 5-2.5 7.5T696-361q-5 0-8-2.5t-3-7.5q0-81-60.5-136T481-562q-83 0-142.5 55T279-371q0 85 29.5 145T396-106q4 4 3.5 7.5T396-92q-2 2-6.5 3.5T381-92q-58-60-90.5-126T258-371q0-89 65.5-150T481-582Zm-1 200q5 0 7.5 3t2.5 8q0 81 59.5 133.5T687-185q8 0 19-1t24-3q5-1 8 1.5t4 5.5q1 4-.5 7t-6.5 4q-18 5-31.5 5.5t-16.5.5q-88 0-152.5-58.5T470-371q0-5 2.5-8t7.5-3Z",
  password: "M111-261h739q13 0 21.5 8.5T880-231q0 13-9 22t-22 9H110q-13 0-21.5-9T80-231q0-13 9-21.5t22-8.5Zm45-260-27 48q-5 8-13.5 10.5T99-465q-8-5-11-14t2-17l28-48H62q-9 0-15.5-7T40-567q0-9 7-15.5t16-6.5h55l-28-48q-5-8-2.5-17T98-668q8-5 17-2t14 11l27 47 27-48q5-8 13.5-10.5T213-668q8 5 11 14t-2 17l-28 48h56q9 0 15.5 6.5T272-567q0 9-6.5 16t-15.5 7h-56l28 48q5 8 2.5 17T214-465q-8 5-17 2t-14-11l-27-47Zm324 0-26 47q-5 8-14.5 10.5T422-466q-8-5-10.5-14.5T414-498l28-48h-56q-9 0-15.5-7t-6.5-16q0-9 7-15.5t16-6.5h55l-28-48q-5-8-2.5-17t10.5-14q8-5 17-2t14 11l27 47 27-48q5-8 13.5-10.5T537-670q8 5 11 14t-2 17l-28 48h56q9 0 15.5 6.5T596-569q0 9-6.5 16t-15.5 7h-56l29 48q5 8 2 17.5T538-466q-8 5-17.5 2T506-475l-26-46Zm324 0-26 47q-5 8-14.5 10.5T746-466q-8-5-10.5-14.5T738-498l28-48h-56q-9 0-15.5-7t-6.5-16q0-9 7-15.5t16-6.5h55l-28-48q-5-8-2.5-17t10.5-14q8-5 17-2t14 11l27 47 27-48q5-8 13.5-10.5T861-670q8 5 11 14t-2 17l-28 48h56q9 0 15.5 6.5T920-569q0 9-6.5 16t-15.5 7h-56l29 48q5 8 2 17.5T862-466q-8 5-17.5 2T830-475l-26-46Z",
  search: "M378-329q-108.16 0-183.08-75Q120-479 120-585t75-181q75-75 181.5-75t181 75Q632-691 632-584.85 632-542 618-502q-14 40-42 75l242 240q9 8.56 9 21.78T818-143q-9 9-22.22 9-13.22 0-21.78-9L533-384q-30 26-69.96 40.5Q423.08-329 378-329Zm-1-60q81.25 0 138.13-57.5Q572-504 572-585t-56.87-138.5Q458.25-781 377-781q-82.08 0-139.54 57.5Q180-666 180-585t57.46 138.5Q294.92-389 377-389Z",
  warning: "M92-120q-9 0-15.5-4T66-135q-4-7-4.5-14.5T66-165l388-670q5-8 11.5-11.5T480-850q8 0 14.5 3.5T506-835l388 670q5 8 4.5 15.5T894-135q-4 7-10.5 11t-15.5 4H92Zm52-60h672L480-760 144-180Zm361.5-65.5Q514-254 514-267t-8.5-21.5Q497-297 484-297t-21.5 8.5Q454-280 454-267t8.5 21.5Q471-237 484-237t21.5-8.5Zm0-111Q514-365 514-378v-164q0-13-8.5-21.5T484-572q-13 0-21.5 8.5T454-542v164q0 13 8.5 21.5T484-348q13 0 21.5-8.5ZM480-470Z",
  enter: "m236-449 145 145q9 9 8.5 21t-9.5 21q-9 9-21.5 9t-21.5-9L141-458q-5-5-7-10t-2-11q0-6 2-11t7-10l197-197q9-9 21.5-9t21.5 9q9 9 9 21.5t-9 21.5L235-508h545v-142q0-13 8.5-21.5T810-680q13 0 21.5 8.5T840-650v141q0 25-17.5 42.5T780-449H236Z",
}

function glyph(name: keyof typeof GLYPHS): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  svg.setAttribute("viewBox", "0 -960 960 960")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(ns, "path")
  path.setAttribute("d", GLYPHS[name])
  path.setAttribute("fill", "currentColor")
  svg.append(path)
  return svg
}

/** What leads a row: an item's letter on its tint, as in the app, or a glyph. Decoration. */
function tile(lead: string | { icon: keyof typeof GLYPHS }): HTMLElement {
  const t = el("span", "tile")
  t.setAttribute("aria-hidden", "true")
  const letter = typeof lead === "string" ? letterOf(lead) : ""
  if (typeof lead !== "string") t.append(glyph(lead.icon))
  else if (letter) {
    t.dataset.tint = String(tintOf(lead))
    // Generated content (ui.css), so the letter isn't read before the title.
    t.dataset.letter = letter
  }
  return t
}

/** One choice: its tile, its title over one quiet line, and the Enter mark while it has the focus. */
function row(title: string, sub: string, onPick: (e: MouseEvent) => void, badge?: string, lead: string | { icon: keyof typeof GLYPHS } = title): HTMLElement {
  const b = el("button", "item")
  const words = el("span", "words")
  const t = el("span", "title")
  t.append(el("span", "title-text", title || "Untitled"))
  if (badge) t.append(el("span", "badge", badge))
  words.append(t)
  if (sub) words.append(document.createTextNode(" "), el("span", "sub", sub))
  const enter = el("span", "enter")
  enter.append(glyph("enter"))
  b.append(tile(lead), words, enter)
  b.addEventListener("click", onPick)
  return b
}

/** The foot of a list of choices: whose menu this is, and the way to fix what it takes the fields for. */
function foot(data: MenuData): HTMLElement {
  const f = el("div", "foot")
  f.append(el("h1", "brand", "Lockdown"))
  const fix = el("button", "link", "Fix this page")
  fix.addEventListener("click", async (e) => {
    if (!deliberate(e)) return
    const r = await send<{ ok?: boolean; error?: string }>({ t: "menu_fix" })
    if (r?.error) message(data.host, r.error)
  })
  f.append(fix)
  return f
}

/**
 * A scrolling list of choices: the rows are list items of a `role="list"`
 * (design review R7: a list's children must be its items), and anything
 * after them, such as "Use another device", sits below the list in the same
 * scroller, not inside it.
 */
function choices(label: string, rows: HTMLElement[], after: HTMLElement[] = []): HTMLElement {
  const scroller = el("div", "list")
  const list = el("div")
  list.setAttribute("role", "list")
  list.setAttribute("aria-label", label)
  for (const r of rows) {
    const li = el("div")
    li.setAttribute("role", "listitem")
    li.append(r)
    list.append(li)
  }
  scroller.append(list, ...after)
  return scroller
}

function renderMenu(data: MenuData) {
  knownSite = data.site ? { host: data.host, site: data.site } : null
  if (data.link.link !== "ready") return message(data.host, data.link.message || "Lockdown isn't reachable.")
  if (!data.link.paired) return renderPairOffer(data)
  if (data.link.locked) return message(data.host, "Lockdown is locked. Unlock it to fill.")
  const list: HTMLElement[] = []
  const what = data.kind
  // A sign-up's or a change's password field: a strong password first.
  if (data.suggest) {
    const s = data.suggest
    list.push(
      row("Use a strong password", s.site ? `Follows ${s.site.host}'s rules` : `Made by Lockdown · ${Math.round(s.bits)} bits, ${s.strength}`, (e) => {
        if (deliberate(e)) void suggestPick(data)
      }, undefined, { icon: "password" }),
    )
  }
  if (what === "login" || what === "code") {
    for (const c of data.logins as LoginCandidate[]) {
      const sub = c.crown_jewel ? "Protected" : what === "code" ? `One-time code · ${c.username}` : c.username || c.saved || ""
      list.push(
        row(c.title, sub, (e) => {
          if (deliberate(e)) void pick(data, c.item_id, what, what === "code" ? c.code_field : null, false, { title: c.title, sub })
        }, c.decision === "exact" ? undefined : c.decision === "equivalent" ? "Related site" : "Same site"),
      )
    }
  } else {
    for (const w of data.wallet as WalletEntry[]) {
      list.push(
        row(w.title, w.crown_jewel ? "Protected" : w.subtitle, (e) => {
          if (deliberate(e)) void pick(data, w.item_id, what, null, false)
        }),
      )
    }
  }
  // A page asking for a passkey (conditional mediation): its passkeys, under the logins, each by its account.
  for (const p of (data.passkeys ?? []) as PasskeyOption[]) {
    list.push(
      row("Use a passkey", p.user_name || p.user_display_name || p.title, (e) => {
        if (deliberate(e)) void pick(data, p.item_id, "passkey", p.credential_id, false)
      }, undefined, { icon: "passkey" }),
    )
  }
  if (list.length === 0) return data.search ? renderSearch(data) : close()
  const after: HTMLElement[] = []
  if ((data.passkeys ?? []).length > 0) {
    const other = el("button", "link", "Other device or key")
    other.addEventListener("click", (e) => {
      if (deliberate(e)) void send({ t: "menu_passkey_other" })
    })
    after.push(other)
  }
  root.replaceChildren(choices(`Lockdown's choices for ${data.host}`, list, after), foot(data))
  size(true)
  arm()
}

// --- pairing from the menu (docs/plan/27-web-server-finish.md §5) ----------
//
// The same pairing the popup starts (a fresh key here, a request in the app,
// one code shown on both sides and approved in the app), reachable from the
// menu so a browser that can't open the popup pairs from any sign-in page.

/** Not paired yet: one button to start pairing, armed like every choice. */
function renderPairOffer(data: MenuData) {
  root.replaceChildren(header(data.host))
  const p = el("p", "msg", "Connect this browser to Lockdown to fill here.")
  p.setAttribute("role", "status")
  if (data.link.message) p.append(el("span", "sub block", data.link.message))
  const row = el("div", "actions")
  const go = el("button", "primary", "Connect this browser")
  go.addEventListener("click", (e) => {
    if (deliberate(e)) void startPairing(data)
  })
  row.append(go)
  root.append(p, row)
  size(true)
  arm()
}

async function startPairing(data: MenuData) {
  if (visible === false) return message(data.host, "Something on the page covers Lockdown's menu. Close it, then try again.", "stop")
  const state = await send<LinkState & { error?: string }>({ t: "menu_pair", frame_visible: visible })
  if (!state || state.error) return message(data.host, state?.error ?? "Lockdown couldn't connect this browser.", "fact")
  if (!state.pairing) return message(data.host, state.message || "Lockdown couldn't connect this browser.", "fact")
  root.replaceChildren(header(data.host))
  const lead = el("p", "msg", "Check that Lockdown on this computer shows this code, then approve it there.")
  lead.setAttribute("role", "status")
  const code = el("p", "msg code", state.pairing.code)
  code.setAttribute("aria-label", `Code to compare ${state.pairing.code.split("").join(" ")}`)
  root.append(lead, code)
  size(true)
  void waitForPairing(data)
}

/** Asks the background each second until the app answered. */
async function waitForPairing(data: MenuData) {
  const started = Date.now()
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000))
    const s = await send<LinkState & { error?: string }>({ t: "menu_link" }).catch(() => null)
    if (!s || s.error) return message(data.host, s?.error ?? "This menu isn't open any more.")
    if (s.pairing && Date.now() - started < 130_000) continue
    if (!s.paired) return message(data.host, s.message || "This browser isn't connected.", "fact")
    const next = await send<MenuData & { error?: string }>({ t: "menu_data" })
    if (!next || next.error) return message(data.host, next?.error ?? "Lockdown isn't reachable.")
    shownAt = Date.now()
    return renderMenu(next)
  }
}

async function renderPrompt() {
  const { offer } = await send<{ offer: SaveOffer | null }>({ t: "prompt_data" })
  if (!offer) return close()
  root.replaceChildren(header(""))
  const q =
    offer.kind === "update" ? `Update the password for ${offer.title} in Lockdown?` : `Save this login for ${offer.title} in Lockdown?`
  const p = el("p", "msg ask", q)
  if (offer.username) p.append(el("span", "sub block", offer.username))
  const actions = el("div", "actions")
  const yes = el("button", "primary", offer.kind === "update" ? "Update" : "Save")
  const no = el("button", "secondary", "Not now")
  const answer = (save: boolean) => async (e: MouseEvent) => {
    if (!deliberate(e)) return
    yes.dataset.busy = no.dataset.busy = "1"
    yes.disabled = no.disabled = true
    const r = await send<{ done?: boolean; error?: string }>({ t: "prompt_answer", save })
    if (r?.error) message("", r.error, "fact")
  }
  yes.addEventListener("click", answer(true))
  no.addEventListener("click", answer(false))
  actions.append(yes, no)
  root.append(p, actions)
  size(false)
  arm()
}

// --- the passkey sheet (docs/plan/19-passkeys.md §3) ---------------------

function busy(host: string, text: string) {
  root.replaceChildren(header(host))
  const p = el("p", "msg", text)
  p.setAttribute("role", "status")
  root.append(p)
  size(false)
}

/** A stop with one way out; `lead` false for a fact (no "Stop:", Lockdown 26). */
function stop(host: string, text: string, label = "OK", lead = true) {
  root.replaceChildren(header(host))
  const p = el("p", "msg stop")
  stopWords(p, text, lead)
  p.setAttribute("role", "alert")
  const row = el("div", "actions")
  const ok = el("button", "secondary", label)
  ok.addEventListener("click", close)
  row.append(ok)
  root.append(p, row)
  size(false)
  arm()
}

function anotherDevice(): HTMLButtonElement {
  const b = el("button", "link", "Other device or key")
  b.addEventListener("click", (e) => {
    if (deliberate(e)) void send({ t: "pk_sheet_handoff" })
  })
  return b
}

async function sheetPick(d: SheetData, o: PasskeyOption, confirmed: boolean) {
  if (visible === false) return stop(d.host, "Something on the page covers Lockdown. Close it, then try again.")
  if (confirmed) busy(d.host, "Checking it's you…")
  const a = await send<PickAnswer & { error?: string }>({ t: "pk_sheet_pick", item_id: o.item_id, credential_id: o.credential_id, confirmed, frame_visible: visible })
  if (a?.done) return
  if (a?.confirm) {
    root.replaceChildren(header(d.host))
    const p = el("p", "msg ask", a.confirm)
    p.setAttribute("role", "status")
    const row = el("div", "actions")
    const go = el("button", "primary", "Sign in")
    go.addEventListener("click", (e) => {
      if (deliberate(e)) void sheetPick(d, o, true)
    })
    const back = el("button", "secondary", "Back")
    back.addEventListener("click", () => renderSheet(d))
    row.append(go, back)
    root.append(p, row)
    size(false)
    shownAt = Date.now()
    arm()
    go.focus()
    return
  }
  stop(d.host, a?.refuse ?? a?.error ?? "Lockdown didn't sign in.", "OK", Boolean(a?.refuse))
}

async function sheetCreate(d: SheetData) {
  if (visible === false) return stop(d.host, "Something on the page covers Lockdown. Close it, then try again.")
  busy(d.host, "Saving the passkey…")
  const a = await send<PickAnswer & { error?: string }>({ t: "pk_sheet_create", frame_visible: visible })
  if (a?.done) return
  stop(d.host, a?.refuse ?? a?.error ?? "Lockdown didn't save the passkey.", "OK", Boolean(a?.refuse))
}

function renderSheet(d: SheetData) {
  knownSite = d.site ? { host: d.host, site: d.site } : null
  root.replaceChildren(header(d.host))
  const site = d.rp_name || d.rp_id
  if (d.kind === "locked") {
    const p = el("p", "msg", "Lockdown is locked. Unlock it on this computer to use your passkeys here.")
    p.setAttribute("role", "status")
    const row = el("div", "actions")
    const again = el("button", "primary", "Try again")
    again.addEventListener("click", async (e) => {
      if (!deliberate(e)) return
      const next = await send<SheetData & { error?: string }>({ t: "pk_sheet_retry" })
      if (next && !next.error) renderSheet(next)
    })
    row.append(again, anotherDevice())
    root.append(p, row)
    size(false)
    arm()
    return
  }
  if (d.kind === "create") {
    const plan = d.plan
    if (!plan) return stop(d.host, "This request isn't open any more.", "OK", false)
    if (plan.excluded) return stop(d.host, `Lockdown already holds a passkey for this account on ${plan.rp_id}.`, "OK", false)
    const p = el("p", "msg ask", `Save a passkey for ${site} in Lockdown?`)
    p.append(
      el(
        "span",
        "sub block",
        plan.item_id ? `As ${plan.user_name}, in your login “${plan.title}”.` : `As ${plan.user_name}, in a new login for ${plan.rp_id}.`,
      ),
    )
    const row = el("div", "actions")
    const save = el("button", "primary", "Save passkey")
    save.addEventListener("click", (e) => {
      if (deliberate(e)) void sheetCreate(d)
    })
    const cancel = el("button", "secondary", "Cancel")
    cancel.addEventListener("click", close)
    row.append(save, cancel)
    root.append(p, row, anotherDevice())
    size(true)
    arm()
    return
  }
  const lead = el("p", "msg ask", `Sign in to ${d.rp_id} with a passkey`)
  const rows = d.options.map((o) =>
    row(o.title, o.user_name || o.user_display_name, (e) => {
      if (deliberate(e)) void sheetPick(d, o, false)
    }, undefined, { icon: "passkey" }),
  )
  root.append(lead, choices(`Passkeys for ${d.rp_id}`, rows, [anotherDevice()]))
  size(true)
  arm()
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") close()
})

if (!/^[0-9a-f]{32}$/.test(nonce ?? "")) {
  root.textContent = ""
} else if (mode === "prompt") {
  void renderPrompt()
} else if (mode === "passkey") {
  void send<SheetData & { error?: string }>({ t: "pk_sheet" }).then((d) => {
    if (!d || d.error) return message("", d?.error ?? "This request isn't open any more.")
    renderSheet(d)
  })
} else {
  void send<MenuData & { error?: string }>({ t: "menu_data" }).then((d) => {
    if (!d || d.error) return message("", d?.error ?? "Lockdown isn't reachable.")
    renderMenu(d)
  })
}
