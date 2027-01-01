// The toolbar popup (the approved Extension board, D1064; brief B1,
// docs/plan/87-redesign-popup.md): pairing with the app, the logins for the
// page in front, its one-time code, what was used lately, and search over the
// core's one index (ranked, a typo forgiven, never a secret). Copies go
// through the desktop's clipboard path. It shows summaries only: title,
// username, site, kind (D113 for protected items). The in-page menu and
// prompts stay plain HTML (frame.ts): they load nothing a page could influence.
//
// The frame: 360 wide, as tall as its content up to 600. A top line holds the
// mark, the page's host and the ⋯ (Fix this page, Lock Lockdown). Where the
// popup can't act (connecting, no app, not paired, pairing, locked) it says so
// in one centred column and offers the way out. Where it can: Search, For this
// site, Recently used, one status line, and Open Lockdown and New login at the
// foot. Every row is one anatomy: its tile, its title over one quiet line, and
// one action at its end (review R16). Mono is for codes alone. Every look
// comes from unicron's props: no className on a unicron part (the popup's
// ratchet is 0); layout wrappers are plain elements.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import {
  Badge,
  Banner,
  Button,
  DigitGroups,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  NativeSelect,
  NativeSelectOption,
  SearchField,
  SectionHeader,
  Spinner,
  ToggleRow,
  TruncatedText,
} from "@unicron/ui"

import { OPEN_HOW, type AliasOption, type ChangeLink, type FieldMatch, type FieldRole, type FillFix, type LinkState, type OpenedApp, type PageField, type PageMatches, type PickAnswer, type SearchItem, type ShownCode, type SiteFixView } from "../shared/protocol"
import { FadeText, LockMark, Tile, TimePill } from "./marks"

const params = new URLSearchParams(location.search)
const tabParam = params.has("tab") ? Number(params.get("tab")) : undefined

function send<T>(msg: Record<string, unknown>): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>
}

type Say = (text: string) => void

/** How long a code shown here stays on screen. */
const SHOWN_CODE_MS = 30_000

type Site = { url?: string; tab_id?: number; matches: PageMatches | null; /** The menu's "Fix this page" opened this popup. */ fix?: boolean }

/** The host the top line names: the matcher's, or the address's for a web page it had nothing for. */
function hostOf(site: Site | null): string {
  if (!site) return ""
  if (site.matches?.host) return site.matches.host
  try {
    const u = new URL(site.url ?? "")
    return /^https?:$/.test(u.protocol) ? u.host : ""
  } catch {
    return ""
  }
}


export function Popup() {
  const [state, setState] = useState<LinkState | null>(null)
  const [status, setStatus] = useState("")
  const [site, setSite] = useState<Site | null>(null)
  const start = useCallback(() => {
    setState(null)
    void send<LinkState>({ t: "status" }).then(setState)
  }, [])
  useEffect(start, [start])
  // Waiting on a pairing or an unlock: ask again each second until it changes.
  useEffect(() => {
    if (!state || state.link !== "ready" || !(state.pairing || state.locked)) return
    const poll = setInterval(async () => {
      const s = await send<LinkState>({ t: "status" })
      if (s.pairing) return
      setState(s)
    }, 1000)
    return () => clearInterval(poll)
  }, [state])
  const canAct = state?.link === "ready" && state.paired && !state.locked
  // The page in front, once the popup can act on it.
  useEffect(() => {
    if (!canAct) return
    void send<Site>({ t: "site", tab_id: tabParam }).then((s) => setSite(s ?? { matches: null }))
  }, [canAct])
  const host = canAct ? hostOf(site) : ""
  const [view, setView] = useState<"main" | "fix">("main")
  const more = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (site?.fix) setView("fix")
  }, [site])
  const back = () => {
    setView("main")
    // Closing the second view returns focus to what opened it.
    requestAnimationFrame(() => more.current?.focus())
  }
  const lock = async () => {
    const next = await send<LinkState & { error?: string }>({ t: "lock" })
    if (!next || next.error) setStatus(next?.error ?? "Lockdown didn't lock.")
    else setState(next)
  }

  return (
    <main className="flex max-h-[600px] w-[360px] flex-col bg-surface-ground text-text-body">
      <header className="flex min-h-12 shrink-0 items-center gap-2 ps-4 pe-2">
        <LockMark />
        {host ? (
          <span className="min-w-0 flex-1 type-ui text-text-secondary" data-popup-host="">
            <TruncatedText cut="middle">{host}</TruncatedText>
          </span>
        ) : (
          <span className="flex-1 type-ui text-text-secondary">Lockdown</span>
        )}
        {canAct && view === "main" && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button ref={more} variant="ghost" size="icon" aria-label="More">
                  <Icon name="overflow-menu--horizontal" />
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              {(site?.matches?.logins.length ?? 0) > 0 && (
                <>
                  <DropdownMenuItem onClick={() => setView("fix")}>Fix this page</DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onClick={() => void lock()}>Lock Lockdown</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3">
      {!state ? (
        <Column>
          <h1 className="sr-only">Lockdown</h1>
          <p className="flex items-center gap-2 type-body text-muted-foreground">
            <Spinner /> Connecting to Lockdown…
          </p>
        </Column>
      ) : canAct && view === "fix" ? (
        <FixView tabId={site?.tab_id} onBack={back} say={setStatus} />
      ) : canAct ? (
        <Main site={site} say={setStatus} />
      ) : (
        <Link state={state} onChange={setState} onRetry={start} say={setStatus} />
      )}
      <p role="status" aria-live="polite" className={canAct ? "type-caption text-muted-foreground" : "type-caption text-center text-muted-foreground"}>
        {status}
      </p>
      </div>
      {canAct && view === "main" && <Foot state={state} onChange={setState} say={setStatus} />}
    </main>
  )
}

/** The way into the app: its window, or its window on an empty login. */
function Foot({ state, onChange, say }: { state: LinkState; onChange: (s: LinkState) => void; say: Say }) {
  const create = async () => {
    const r = await send<{ shown?: boolean; error?: string }>({ t: "new_login" })
    say(r?.shown ? "A new login is open in Lockdown." : (r?.error ?? OPEN_HOW))
  }
  return (
    <footer className="flex shrink-0 items-center justify-between px-1 py-1.5 rule-t">
      <OpenLockdown state={state} onChange={onChange} say={say} />
      <Button variant="ghost" onClick={() => void create()}>
        New login
      </Button>
    </footer>
  )
}

/** The states where the popup can't act: one centred column. */
function Column({ children }: { children: ReactNode }) {
  return <section className="flex flex-col items-center gap-3 py-6 text-center">{children}</section>
}

function Title({ children }: { children: ReactNode }) {
  return <h1 className="type-subtitle text-foreground">{children}</h1>
}

function Body({ children }: { children: ReactNode }) {
  return <p className="type-body text-muted-foreground">{children}</p>
}

/** The column's buttons, one under the other. */
function Ways({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center gap-2 pt-1">{children}</div>
}

function Link({ state, onChange, onRetry, say }: { state: LinkState; onChange: (s: LinkState) => void; onRetry: () => void; say: Say }) {
  const [busy, setBusy] = useState(false)
  const pairing = state.link === "ready" && Boolean(state.pairing)
  // The pairing's live line: said once while the popup waits for the app's yes.
  useEffect(() => {
    if (!pairing) return
    say("Waiting for your approval in Lockdown…")
    return () => say("")
  }, [pairing, say])
  if (state.link !== "ready") {
    return (
      <Column>
        <Title>Lockdown isn't reachable.</Title>
        {state.message && <Body>{state.message}</Body>}
        <Ways>
          <OpenLockdown state={state} onChange={onChange} say={say} primary />
          <Button variant="ghost" onClick={onRetry}>
            Try again
          </Button>
        </Ways>
      </Column>
    )
  }
  if (state.pairing) {
    return (
      <Column>
        <Title>Check the code.</Title>
        <DigitGroups value={state.pairing.code} size="lg" label="Pairing code" />
        <Body>Check that Lockdown on this computer shows this code, then approve it there.</Body>
      </Column>
    )
  }
  if (!state.paired) {
    const pair = async () => {
      setBusy(true)
      const next = await send<LinkState & { error?: string }>({ t: "pair" })
      setBusy(false)
      if (next?.error) say(next.error)
      else onChange(next)
    }
    return (
      <Column>
        <Title>Pair this browser.</Title>
        <Body>{state.message || "Pair it with the Lockdown app on this computer to fill and save sign-ins."}</Body>
        <Ways>
          <Button loading={busy} onClick={() => void pair()}>
            Pair with Lockdown
          </Button>
          <OpenLockdown state={state} onChange={onChange} say={say} />
        </Ways>
      </Column>
    )
  }
  return (
    <Column>
      <Title>Lockdown is locked.</Title>
      <Body>Unlock it in the app to fill and search.</Body>
      <Ways>
        <OpenLockdown state={state} onChange={onChange} say={say} primary />
      </Ways>
    </Column>
  )
}

/** How long the popup waits for an app the host started to answer. */
const LAUNCH_WAIT_MS = 20_000

/**
 * Open Lockdown (review R16): a running app brings its window forward; with
 * none, the native host starts it and the popup waits for it to answer,
 * then shows where things stand. Where neither works, it says how.
 */
function OpenLockdown({ state, onChange, say, primary = false }: { state: LinkState; onChange: (s: LinkState) => void; say: Say; primary?: boolean }) {
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    const r = await send<OpenedApp>({ t: "open_app" })
    if (r?.opened === "shown") {
      say(state.paired && state.locked ? "Lockdown is open on this computer. Unlock it there to fill and search." : "Lockdown is open on this computer.")
    } else if (r?.opened === "launched") {
      say("Opening Lockdown…")
      const until = Date.now() + LAUNCH_WAIT_MS
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 1000))
        const s = await send<LinkState>({ t: "status" })
        if (s?.link === "ready") {
          say("Lockdown is open on this computer.")
          onChange(s)
          break
        }
        if (Date.now() > until) {
          say(OPEN_HOW)
          break
        }
      }
    } else {
      say(r?.error ?? OPEN_HOW)
    }
    setBusy(false)
  }
  return (
    <Button variant={primary ? "default" : "ghost"} loading={busy} onClick={() => void open()}>
      Open Lockdown
    </Button>
  )
}

/**
 * Up and Down move between the rows' actions in a list; from the search
 * field, Down moves into the results (B1: keys).
 */
function moveAmongActions(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
  const list = e.currentTarget
  const actions = Array.from(list.querySelectorAll<HTMLElement>('[data-row-action] button'))
  const at = actions.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  const next = actions[at + (e.key === "ArrowDown" ? 1 : -1)]
  if (!next) return
  e.preventDefault()
  next.focus()
}

/** A list of rows: a plain list, so the rows are its items (review R7). */
function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul role="list" aria-label={label} className="flex flex-col gap-0.5" onKeyDown={moveAmongActions}>
      {children}
    </ul>
  )
}

interface RowProps {
  tile: ReactNode
  title: ReactNode
  /** One quiet line under the title: the person's own words, as written. */
  line?: ReactNode
  badge?: ReactNode
  action?: ReactNode
  menu?: ReactNode
  /** The row the page is most likely for. */
  first?: boolean
}

/** One row: the tile, the title over its line, and one action at the end. */
function Row({ tile, title, line, badge, action, menu, first }: RowProps) {
  return (
    <li className={first ? "flex min-h-13 items-center gap-3 rounded-lg bg-surface-hover px-2 py-2" : "flex min-h-13 items-center gap-3 rounded-lg px-2 py-2"}>
      {tile}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span data-row-title="" className="min-w-0 type-ui-emphasis text-text-body">
            {typeof title === "string" ? <FadeText>{title}</FadeText> : title}
          </span>
          {badge && <span className="shrink-0">{badge}</span>}
        </span>
        {line && (
          <span data-row-line="" className="type-caption text-text-secondary">
            <FadeText>{line}</FadeText>
          </span>
        )}
      </span>
      {(action || menu) && (
        <span data-row-action="" className="flex shrink-0 items-center gap-0.5">
          {action}
          {menu}
        </span>
      )}
    </li>
  )
}

/** A protected item's line: a small lock and the word. */
function Guarded({ kind }: { kind?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name="locked" size={12} />
      {kind ? `Protected ${kind}` : "Protected"}
    </span>
  )
}

/** A code as it is read: in two groups. */
const grouped = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code)

/** A code shown in the popup, until it turns over. */
type Shown = ShownCode & { key: string; until: number }

/** Shows one code at a time, through the app's own gate, and forgets it when it turns over. */
function useShownCode(say: Say) {
  const [shown, setShown] = useState<Shown | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!shown) return
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= shown.until) setShown(null)
    }, 250)
    return () => clearInterval(t)
  }, [shown])
  const show = async (key: string, item_id: string, field_id?: string) => {
    const r = await send<ShownCode & { error?: string }>({ t: "code_show", item_id, field_id })
    if (!r || r.error) return say(r?.error ?? "Lockdown didn't show the code.")
    setNow(Date.now())
    setShown({ ...r, key, until: Date.now() + Math.min(SHOWN_CODE_MS, (r.seconds_left ?? 30) * 1000) })
  }
  return { shown, left: shown ? Math.max(0, (shown.until - now) / 1000) : 0, show }
}

/** The code itself, in mono, with the time it has left. A counter's code has no clock. */
function CodeWords({ shown, left }: { shown: Shown; left: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="font-mono type-body tabular-nums" aria-label={`Code ${shown.code.split("").join(" ")}`}>
        {grouped(shown.code)}
      </span>
      {shown.seconds_left !== null && <TimePill left={left} period={30} />}
    </span>
  )
}

function Main({ site, say }: { site: Site | null; say: Say }) {
  const [query, setQuery] = useState("")
  const lookalike = site?.matches?.lookalike_of ?? []
  return (
    <>
      <h1 className="sr-only">Lockdown</h1>
      <Search query={query} onQuery={setQuery} lookalike={lookalike} listed={site?.matches?.logins.map((l) => l.item_id) ?? []} say={say}>
        {site && <SiteSection site={site} say={say} />}
        {site && <Aliases site={site} say={say} />}
      </Search>
    </>
  )
}

function SiteSection({ site, say }: { site: Site; say: Say }) {
  const m = site.matches
  const { shown, left, show } = useShownCode(say)
  if (!m) return null
  const stop = m.lookalike_of.length > 0
  const fill = async (itemId: string, title: string) => {
    if (site.tab_id === undefined) return
    const r = await send<PickAnswer & { error?: string }>({ t: "fill_tab", tab_id: site.tab_id, item_id: itemId })
    say(r?.done ? `Filled ${title}.` : (r?.confirm ?? r?.refuse ?? r?.error ?? "Lockdown didn't fill."))
  }
  const copyCode = async (itemId: string, field: string, title: string) => {
    const r = await send<{ clears_in_secs?: number; error?: string }>({ t: "copy", item_id: itemId, field_id: field })
    say(r?.error ?? `Copied the code for ${title}. Lockdown clears it in ${r?.clears_in_secs} seconds.`)
  }
  return (
    <>
      {stop && (
        // D166: the stop, and no Fill anywhere on a page that imitates a saved site.
        <Banner size="compact" title="Stop:" body={`${m.host} isn't ${m.lookalike_of.join(", ")}. It only looks like a site you have a login for. Lockdown won't fill here.`} />
      )}
      {m.logins.length > 0 && (
        <section className="flex flex-col gap-1">
          <SectionHeader inset title="For this site" />
          <Rows label={`Logins for ${m.host}`}>
            {m.logins.flatMap((c, i) => {
              const title = c.title || m.host
              const field = c.code_field
              const showing = shown?.key === c.item_id
              const rows = [
                <Row
                  key={c.item_id}
                  first={i === 0 && !stop}
                  tile={<Tile title={title} />}
                  title={title}
                  line={c.crown_jewel ? <Guarded /> : [c.username, c.asked && "From quick access"].filter(Boolean).join(" · ")}
                  action={
                    stop ? undefined : (
                      <Button variant={i === 0 ? "default" : "ghost"} size="sm" aria-label={`Fill ${title}`} onClick={() => void fill(c.item_id, title)}>
                        Fill
                      </Button>
                    )
                  }
                  menu={<ChangePassword itemId={c.item_id} title={title} say={say} />}
                />,
              ]
              if (field && !stop)
                rows.push(
                  <Row
                    key={`${c.item_id}:code`}
                    tile={<Tile title="" kind="timer" />}
                    title={showing ? <CodeWords shown={shown} left={left} /> : "One-time code"}
                    line={showing ? "One-time code" : title}
                    action={
                      showing ? (
                        <Button variant="ghost" size="sm" aria-label={`Copy code for ${title}`} onClick={() => void copyCode(c.item_id, field, title)}>
                          Copy
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" aria-label={`Show code for ${title}`} onClick={() => void show(c.item_id, c.item_id, field)}>
                          Show
                        </Button>
                      )
                    }
                  />,
                )
              return rows
            })}
          </Rows>
        </section>
      )}
    </>
  )
}

type Opened = { kind: ChangeLink["kind"]; checked: boolean; note: string | null; host: string; error?: string }

/** The security center's checked change-password link (docs/plan/23-bridges.md §7), in the row's menu. */
function ChangePassword({ itemId, title, say }: { itemId: string; title: string; say: Say }) {
  const open = async () => {
    const r = await send<Opened>({ t: "change_link", item_id: itemId })
    if (!r || r.error) {
      say(r?.error ?? "Lockdown couldn't find where to change it.")
      return
    }
    if (r.kind === "well_known") say(`Opened the change-password page for ${title}.`)
    else if (r.kind === "recipe") say(`Opened the page where ${r.host} changes passwords.${r.note ? ` ${r.note}` : ""}`)
    else say(r.checked ? `${r.host} has no change-password page Lockdown could find, so its front page is open.` : `Opened ${r.host}; look for its password settings.`)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${title}`}>
            <Icon name="overflow-menu--horizontal" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => void open()}>Change password</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// --- "Fix this page": per-site fill fixes (docs/plan/23-bridges.md §5) -----------

const ROLES: [FieldRole | "", string][] = [
  ["", "Lockdown decides"],
  ["username", "Username or email"],
  ["password", "Password"],
  ["new_password", "New password"],
  ["code", "One-time code"],
  ["ignore", "Not a sign-in field"],
]

const fieldName = (f: PageField) => f.label || f.name || f.id || f.autocomplete

/** How a fix names a field: its id and name, or its autocomplete when it has neither. */
const matchFor = (f: PageField): FieldMatch => ({ id: f.id || null, name: f.name || null, autocomplete: f.id || f.name ? null : f.autocomplete || null })

const sameMatch = (a: FieldMatch, b: FieldMatch) =>
  (a.id ?? null) === (b.id ?? null) && (a.name ?? null) === (b.name ?? null) && (a.autocomplete ?? null) === (b.autocomplete ?? null)

type Fields = { host: string; fields: PageField[]; view: SiteFixView | null; error?: string }

/** Fix this page: a second view inside the popup (B1), in place of a disclosure. */
function FixView({ tabId, onBack, say }: { tabId?: number; onBack: () => void; say: Say }) {
  const [data, setData] = useState<Fields | null>(null)
  const [never, setNever] = useState(false)
  const [roles, setRoles] = useState<Record<number, FieldRole | "">>({})
  const [busy, setBusy] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // A pushed view moves focus to its title.
    title.current?.focus()
    void send<Fields>({ t: "fix_fields", tab_id: tabId }).then((r) => {
      setData(r ?? { host: "", fields: [], view: null, error: "Lockdown couldn't read this page." })
      setNever(r?.view?.never === true && r.view.never_source === "yours")
      const mine: Record<number, FieldRole | ""> = {}
      r?.fields.forEach((f, i) => {
        mine[i] = r.view?.fields.find((x) => x.source === "yours" && sameMatch(x.match, matchFor(f)))?.role ?? ""
      })
      setRoles(mine)
    })
  }, [tabId])
  const save = async () => {
    if (!data) return
    const fix: FillFix = {
      never,
      fields: data.fields.flatMap((f, i) => (roles[i] ? [{ match: matchFor(f), role: roles[i] as FieldRole }] : [])),
    }
    setBusy(true)
    const done = await send<{ logins?: number; error?: string }>({ t: "fix_set", tab_id: tabId, fix })
    setBusy(false)
    if (!done || done.error) say(done?.error ?? "Lockdown didn't keep the fix.")
    else say(`Kept the fix with ${done.logins} ${done.logins === 1 ? "login" : "logins"} for ${data.host}. It works on the page now.`)
  }
  return (
    <section className="flex flex-col gap-3" onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && onBack()}>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={onBack}>
          <Icon name="arrow--left" />
        </Button>
        <h1 ref={title} tabIndex={-1} className="type-subtitle text-foreground outline-none">
          Fix this page
        </h1>
      </div>
      {!data ? (
        <p className="flex items-center gap-2 type-body text-muted-foreground">
          <Spinner /> Reading this page…
        </p>
      ) : data.error ? (
        <Body>{data.error}</Body>
      ) : (
        <>
          <Body>If Lockdown fills the wrong field here, say which is which. It's kept with your logins for this site and syncs with them.</Body>
          <ToggleRow label={`Never fill on ${data.host}`} checked={never} onCheckedChange={(on) => setNever(on === true)} rule="none" />
          {data.view?.never_source === "community" && (
            <Body>
              Lockdown's list says not to fill on {data.host}.{data.view.note ? ` ${data.view.note}` : ""}
            </Body>
          )}
          {data.fields.length ? (
            <Rows label="Fields on this page">
              {data.fields.map((f, i) => (
                <li key={i} className="flex flex-col gap-1.5 px-2 py-2">
                  <label htmlFor={`fix-role-${i}`} className="type-ui-emphasis break-words text-text-body">
                    {fieldName(f)}
                  </label>
                  <span className="type-caption text-text-secondary">{`${f.type} · now ${ROLES.find(([v]) => v === (f.role ?? ""))?.[1].toLowerCase() ?? "an ordinary field"}`}</span>
                  {/* Under the words, not at the row's end: at 336 px a trailing one leaves the name three lines (doc 87 §2). */}
                  <NativeSelect id={`fix-role-${i}`} size="sm" value={roles[i] ?? ""} onChange={(e) => setRoles({ ...roles, [i]: e.target.value as FieldRole | "" })}>
                    {ROLES.map(([value, words]) => (
                      <NativeSelectOption key={value} value={value}>
                        {words}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </li>
              ))}
            </Rows>
          ) : (
            <Body>This page has no fields Lockdown can name.</Body>
          )}
          <div className="flex justify-end">
            <Button loading={busy} onClick={() => void save()}>
              Save fix
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

// --- "Hide my email": an alias for a sign-up form (docs/plan/23-bridges.md §5) -----

function Aliases({ site, say }: { site: Site; say: Say }) {
  const [services, setServices] = useState<AliasOption[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const web = Boolean(site.url && /^https?:/.test(site.url))
  useEffect(() => {
    if (!web) return
    void send<{ services?: AliasOption[] }>({ t: "alias_options" }).then((r) => setServices(r?.services ?? []))
  }, [web])
  if (!web || services.length === 0) return null
  const make = async (svc: AliasOption) => {
    setBusy(svc.item_id)
    say(`Asking ${svc.name} for a new address…`)
    const made = await send<{ address?: string; filled?: boolean; error?: string }>({ t: "alias_fill", tab_id: site.tab_id, item_id: svc.item_id })
    setBusy(null)
    if (!made || made.error || !made.address) say(made?.error ?? "No alias was made.")
    else say(made.filled ? `Made ${made.address} and put it in the email field.` : `Made ${made.address}. This page has no email field to put it in; copy it from here.`)
  }
  return (
    <section className="flex flex-col gap-1">
      <SectionHeader inset title="Hide my email" />
      <Rows label="Alias services">
        {services.map((svc) => (
          <Row
            key={svc.item_id}
            tile={<Tile title={svc.name} kind="alias" />}
            title={svc.name}
            line={svc.domain ? `On ${svc.domain}` : "A new address that forwards to you"}
            action={
              <Button variant="secondary" size="sm" aria-label={`New alias from ${svc.name}`} loading={busy === svc.item_id} onClick={() => void make(svc)}>
                New alias
              </Button>
            }
          />
        ))}
      </Rows>
    </section>
  )
}

// --- quick access: the core's search, copy and a code shown in place ------------

/** A result's line: `kestrel04 · github.com`, or `Protected card`. */
function resultLine(item: SearchItem): ReactNode {
  if (item.crown_jewel) return <Guarded kind={item.kind} />
  return [item.username, item.host || item.subtitle].filter(Boolean).join(" · ") || (item.kind === "code" ? "One-time code" : item.kind)
}

/** How many of the last used items show before anything is typed. */
const RECENT = 5

interface SearchProps {
  query: string
  onQuery: (query: string) => void
  lookalike: string[]
  /** What For this site lists already, so Recently used doesn't say it twice. */
  listed: string[]
  say: Say
  /** What stands between the field and the list while nothing is typed: the page's own. */
  children: ReactNode
}

/**
 * The search field, and under it either the page's logins with what was used
 * lately, or what the words typed find.
 */
function Search({ query, onQuery, lookalike, listed, say, children }: SearchProps) {
  const [items, setItems] = useState<SearchItem[]>([])
  const [confirming, setConfirming] = useState<string | null>(null)
  const { shown, left, show } = useShownCode(say)
  const latest = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const below = useRef<HTMLDivElement>(null)
  const typed = query.trim() !== ""
  // The search has focus as soon as the popup opens (code-display aids).
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    const mine = ++latest.current
    const t = setTimeout(
      async () => {
        const r = await send<{ items?: SearchItem[]; error?: string }>({ t: "search", query })
        // An older search that answers late never replaces a newer one.
        if (mine !== latest.current) return
        setItems(r?.items ?? [])
        if (r?.error) say(r.error)
        else if (query && (r?.items ?? []).length === 0) say("Nothing matches.")
      },
      query ? 120 : 0,
    )
    return () => clearTimeout(t)
  }, [query, say])

  const copy = async (item: SearchItem) => {
    if (lookalike.length > 0 && confirming !== item.item_id) {
      // The paste path's explicit confirm (D166): this page imitates a saved site.
      setConfirming(item.item_id)
      say(`This page imitates ${lookalike.join(", ")}. Copy only if you mean to paste somewhere else.`)
      return
    }
    setConfirming(null)
    const r = await send<{ label?: string; clears_in_secs?: number; error?: string }>({ t: "copy", item_id: item.item_id })
    say(r?.error ?? `Copied the ${r?.label} for ${item.title}. Lockdown clears it in ${r?.clears_in_secs} seconds.`)
  }
  // From the field, Down moves into the rows.
  const intoRows = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowDown") return
    const first = below.current?.querySelector<HTMLElement>("[data-row-action] button")
    if (!first) return
    e.preventDefault()
    first.focus()
  }
  const rows = typed ? items : items.filter((i) => !listed.includes(i.item_id)).slice(0, RECENT)
  return (
    <>
      <div onKeyDown={intoRows}>
        <SearchField ref={input} placeholder="Search Lockdown" aria-label="Search Lockdown" value={query} onValueChange={onQuery} />
      </div>
      <div ref={below} className="flex flex-col gap-3">
        {!typed && children}
        {rows.length > 0 && (
          <section className="flex flex-col gap-1">
            {!typed && <SectionHeader inset title="Recently used" />}
            <Rows label={typed ? "Results" : "Recently used"}>
              {rows.map((item) => {
                const title = item.title || "Untitled"
                const showing = shown?.key === item.item_id
                // One action: Copy, or for a code, Show and then Copy while it is shown.
                const action = !item.copy ? undefined : item.copy.how === "code" && !showing ? (
                  <Button variant="ghost" size="sm" aria-label={`Show code for ${title}`} onClick={() => void show(item.item_id, item.item_id)}>
                    Show
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={confirming === item.item_id ? undefined : `Copy ${item.copy.label} for ${title}`} onClick={() => void copy(item)}>
                    {confirming === item.item_id ? "Copy anyway" : "Copy"}
                  </Button>
                )
                return (
                  <Row
                    key={item.item_id}
                    tile={<Tile title={title} kind={item.kind} />}
                    // The code takes its title's place while it shows, display only (Lockdown 27): Copy is its one copy.
                    title={showing ? <CodeWords shown={shown} left={left} /> : title}
                    line={showing ? title : resultLine(item)}
                    badge={item.exact === false && !showing ? <Badge>Close match</Badge> : undefined}
                    action={action}
                  />
                )
              })}
            </Rows>
          </section>
        )}
      </div>
    </>
  )
}
