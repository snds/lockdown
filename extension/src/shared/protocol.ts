// The shapes the extension and the desktop app exchange through the native
// host (docs/plan/16-browser-extension.md §4). The Rust side is
// apps/desktop/src-tauri/src/browser/handler.rs and crates/app/src/browser.rs.
// Every request is {id, op, ...}; every answer is {id, ok, result} or
// {id, ok: false, error: {code, message}}. The host also sends events of
// its own: {event: "ready" | "refused" | "no_app" | "untrusted_app" |
// "closed" | "unsupported", ...}.

export type Decision = "exact" | "base_domain" | "equivalent" | "lookalike" | "no_match"

export type FillWhat = "login" | "code" | "card" | "identity"

export interface LoginCandidate {
  item_id: string
  title: string
  username: string
  saved: string | null
  rule: string | null
  decision: Decision
  crown_jewel: boolean
  password: boolean
  code_field: string | null
  edited_at: number
  /** Quick access asked to fill this login here a moment ago (docs/plan/26-desktop-finish.md §1); it comes first. */
  asked?: boolean
}

export interface PageMatches {
  host: string
  logins: LoginCandidate[]
  lookalike_of: string[]
  secure: boolean
}

export interface WalletEntry {
  item_id: string
  kind: "card" | "identity"
  title: string
  subtitle: string
  crown_jewel: boolean
}

export interface FillValue {
  role: string
  value: string
}

export type FillAnswer =
  | { verdict: "fill"; values: FillValue[] }
  | { verdict: "confirm"; reason: string }
  | { verdict: "refuse"; reason: string }
  /** A login saved for another site (G12): nothing was read, and the person decides. `allow`: Allow this site is on offer too. */
  | { verdict: "other_site"; reason: string; allow: boolean }
  | { verdict: "none"; reason: string }

export interface SearchItem {
  item_id: string
  kind: string
  title: string
  username: string
  host: string
  subtitle: string
  crown_jewel: boolean
  copy: { label: string; how: string; field_id?: string } | null
  /** `false` when the core's index forgave a typo to find it (docs/plan/26-desktop-finish.md §1). */
  exact?: boolean
}

/** A one-time code shown in the popup: the code valid now and how long it lasts. */
export interface ShownCode {
  code: string
  seconds_left: number | null
  title: string
}

export interface SaveOffer {
  offer_id?: string
  kind: "new" | "update" | "same"
  title: string
  username?: string
}

export interface DesktopError {
  code: string
  message: string
}

/** What the background knows about its link to the app, for the popup. */
export interface LinkState {
  /** connecting, ready, no_app, refused, untrusted_app, closed, unsupported, error */
  link: string
  message: string
  paired: boolean
  locked: boolean
  /** A pairing in progress: the code the desktop gave, to compare. */
  pairing: { code: string } | null
  /** The app offers Lockdown as the passkey provider in pages. */
  passkeys: boolean
}

/** The menu's view of one field, built by the background for the frame. */
export interface MenuData {
  kind: FillWhat
  link: LinkState
  host: string
  /** The host's registrable domain (eTLD+1, by the Public Suffix List), kept whole when the host is cut (Lockdown 26). */
  site?: string
  logins: LoginCandidate[]
  wallet: WalletEntry[]
  lookalike_of: string[]
  /** Why there is nothing to offer, in plain words. */
  note: string | null
  /** No login is saved for this site: the menu is a search of all of them (G12). */
  search?: boolean
  /** Passkeys for a page that asked for one with conditional mediation,
   *  listed with its logins. */
  passkeys: PasskeyOption[]
  /** A field for a new password: the strong password Lockdown would make
   *  for it, by its rules only (docs/plan/21-vault-depth.md). */
  suggest?: PasswordSuggestion | null
}

/** What the app's `password_rule` answers: the rules a suggested
 *  password follows, never the password. */
export interface PasswordSuggestion {
  words: string
  bits: number
  strength: string
  /** The site's rules, saved on its login or published by the site. */
  site: { host: string; rule: string; words: string; source: "saved" | "published" } | null
}

export interface PickAnswer {
  done?: boolean
  confirm?: string
  refuse?: string
  /** Saved for another site (G12): Fill once, or Allow this site where `allow`. */
  other_site?: { reason: string; allow: boolean }
}

/** One passkey a page may be offered (no secret): from `passkey_options`. */
export interface PasskeyOption {
  item_id: string
  credential_id: string
  title: string
  user_name: string
  user_display_name: string
}

/** Where a new passkey would go: from `passkey_plan`. */
export interface PasskeyPlan {
  rp_id: string
  excluded: boolean
  item_id: string | null
  title: string
  user_name: string
}

/** What the passkey sheet shows. */
export interface SheetData {
  kind: "get" | "create" | "locked"
  host: string
  /** The host's registrable domain, kept whole when the host is cut (Lockdown 26). */
  site?: string
  rp_id: string
  rp_name: string
  options: PasskeyOption[]
  plan: PasskeyPlan | null
}

// --- bridges (docs/plan/23-bridges.md) ------------------------------------------

/** What a fill fix may call a field. */
export type FieldRole = "username" | "password" | "new_password" | "code" | "ignore"

/** A field named by its own attributes, exactly; never a selector. */
export interface FieldMatch {
  id?: string | null
  name?: string | null
  autocomplete?: string | null
}

/** A fix as the person sets it from the popup: kept on the site's logins. */
export interface FillFix {
  never: boolean
  fields: { match: FieldMatch; role: FieldRole }[]
}

/** What applies on one page: the person's fixes over the community's. */
export interface SiteFixView {
  host: string
  never: boolean
  never_source: "yours" | "community" | null
  fields: { match: FieldMatch; role: FieldRole; source: "yours" | "community" }[]
  note: string | null
  yours: number
}

/** One field on the page, as the popup lists it for a fix (never its value). */
export interface PageField {
  id: string
  name: string
  autocomplete: string
  type: string
  label: string
  /** What Lockdown takes it for now, or `null` for an ordinary field. */
  role: FieldRole | null
}

/** The sign-in providers and their sign-in pages, from the signed site data. */
export interface FederationHints {
  providers: { id: string; name: string; pages: [string, string][] }[]
}

/** The security center's change-password link for a login. */
export interface ChangeLink {
  url: string
  kind: "well_known" | "site_root" | "recipe"
  checked: boolean
  note?: string | null
}

/** An alias service set up in Lockdown, as the popup offers it. */
export interface AliasOption {
  item_id: string
  name: string
  domain: string | null
}

/** What the popup says when the app can't be opened from the browser (the
 *  native host's own words for it are the same). */
export const OPEN_HOW = "Lockdown couldn't open the app from the browser. Open Lockdown from your applications, then unlock it."

/** What the popup's Open Lockdown did (docs/plan/37-cli-popup.md §2):
 *  `shown`, the running app's window came forward; `launched`, the native
 *  host started the app; otherwise `error` says how to open it by hand. */
export interface OpenedApp {
  opened?: "shown" | "launched"
  error?: string
}
