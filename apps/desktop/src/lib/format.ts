import { formatNavCount } from "@unicron/ui"

/** Seconds since the Unix epoch, as a short local date and time. */
export function whenLocal(secs: number | null | undefined): string {
  if (!secs) return "never"
  return new Date(secs * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

/** Seconds since the Unix epoch, as a local date. */
export function dateLocal(secs: number): string {
  return new Date(secs * 1000).toLocaleDateString(undefined, { dateStyle: "medium" })
}

/** The first eight characters of an id, for rows. */
export function shortId(id: string): string {
  return id.slice(0, 8)
}

/**
 * A count in an overline, a chip, a badge or a mark, as every list writes
 * one: a plain number (`7`, `146`), a comma from 1,000 (`1,204`), through
 * Unicron's own formatter so the app and its parts never disagree. `cap` is
 * a mark at an icon's corner, stopping at `99+`.
 */
export function count(n: number, { cap = false }: { cap?: boolean } = {}): string {
  return formatNavCount(Math.max(0, Math.floor(n)), { cap })
}

/** What a count is called aloud: the plain number and its noun ("1 item", "61 items", "3 to fix"). */
export function countName(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
}

/** A countdown, as Unicron's parts write one: `8s` under a minute, `4:12` from one. Never below zero. */
export function countdown(secs: number): string {
  const left = Math.max(0, Math.ceil(secs))
  if (left < 60) return `${left}s`
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
}

const two = (n: number) => String(n).padStart(2, "0")
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** Whole days from `d` to `now`, by the calendar: 0 today, 1 yesterday, below 0 ahead. */
const daysAgo = (d: Date, now: Date) => Math.round((dayStart(now) - dayStart(d)) / 86_400_000)

/** A calendar day with its year: `Aug 14, 2029`. `month` counts from 1. */
export const dayWithYear = (year: number, month: number, day: number): string => `${MONTHS[month - 1]} ${day}, ${year}`

/** A time of day, local: `09:02`. */
export function clockTime(secs: number): string {
  const d = new Date(secs * 1000)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** A date, as the approved boards write one (D1057): `Oct 2`, and `Oct 2, 2025` in another year. Local time. */
export function fullDate(secs: number, nowSecs: number = Date.now() / 1000): string {
  const d = new Date(secs * 1000)
  const sameYear = d.getFullYear() === new Date(nowSecs * 1000).getFullYear()
  return sameYear ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : dayWithYear(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

/** A date and its local time: `Nov 20, 14:00`. */
export const fullDateTime = (secs: number, nowSecs?: number): string => `${fullDate(secs, nowSecs)}, ${clockTime(secs)}`

/**
 * A time in a row: `Today 09:02`, `Yesterday 18:40`, within a week
 * `Mon 09:02`, and any other day as its date (`Nov 2`).
 */
export function rowDate(secs: number, nowSecs: number = Date.now() / 1000): string {
  const d = new Date(secs * 1000)
  const days = daysAgo(d, new Date(nowSecs * 1000))
  if (days === 0) return `Today ${clockTime(secs)}`
  if (days === 1) return `Yesterday ${clockTime(secs)}`
  if (days > 1 && days < 7) return `${DAYS[d.getDay()]} ${clockTime(secs)}`
  return fullDate(secs, nowSecs)
}

/** A time in a sentence: `today at 09:40`, `yesterday at 18:40`, `tomorrow at 02:00`, or the date. */
export function momentWords(secs: number, nowSecs: number = Date.now() / 1000): string {
  const days = daysAgo(new Date(secs * 1000), new Date(nowSecs * 1000))
  const day = days === 0 ? "today" : days === 1 ? "yesterday" : days === -1 ? "tomorrow" : null
  return day ? `${day} at ${clockTime(secs)}` : fullDate(secs, nowSecs)
}

/** A date in a sentence: `today`, `yesterday`, or the date. */
export function shortDate(secs: number, nowSecs: number = Date.now() / 1000): string {
  const days = daysAgo(new Date(secs * 1000), new Date(nowSecs * 1000))
  return days === 0 ? "today" : days === 1 ? "yesterday" : fullDate(secs, nowSecs)
}

/**
 * How long ago, in words, for the tooltip beside a row's clock time (the
 * cross-app rule: rows say the clock time; the relative age is the tip):
 * `just now`, `5 minutes ago`, `3 hours ago`, `2 days ago`.
 */
export function ageWords(secs: number, nowSecs: number = Date.now() / 1000): string {
  const s = Math.max(0, nowSecs - secs)
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`
  if (s < 60) return "just now"
  if (s < 3600) return say(Math.floor(s / 60), "minute")
  if (s < 86_400) return say(Math.floor(s / 3600), "hour")
  return say(Math.floor(s / 86_400), "day")
}
