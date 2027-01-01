import { Icon, IconTile, cn } from "@unicron/ui"

import type { ItemSummary } from "@/core/types"

import { KIND_ICONS } from "./list-model"

/** The kinds named for a site or a service, so a letter says which one; any other kind shows its own glyph. */
const LETTERED = new Set(["login", "passkey", "code"])

/**
 * The tints a letter takes, from Unicron's swatches. Left out: the red,
 * ambers and greens, which say urgent, needs you and verified in Lockdown.
 * Written out so Tailwind finds each.
 */
const TINTS = [
  "bg-[color-mix(in_oklab,var(--swatch-07)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-07)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-08)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-08)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-09)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-09)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-10)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-10)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-11)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-11)_70%,var(--text-body))]",
  "bg-[color-mix(in_oklab,var(--swatch-12)_16%,var(--surface-raised))] text-[color-mix(in_oklab,var(--swatch-12)_70%,var(--text-body))]",
]

/** The same title always takes the same tint, on every device: worked out from its letters, never stored. */
export function tintOf(title: string): number {
  let sum = 0
  for (const c of title.toLowerCase()) sum = (sum * 31 + c.codePointAt(0)!) % 9973
  return sum % TINTS.length
}

/** The first letter or digit of a title, as the tile shows it; empty when it has none. */
export function letterOf(title: string): string {
  return (title.match(/[\p{L}\p{N}]/u)?.[0] ?? "").toUpperCase()
}

/**
 * An item's mark (the approved Vault board, D1054): a login, a passkey or a
 * code by its first letter on a quiet tint, any other kind by its glyph. It
 * never loads a site's icon: that would tell a server what is in the vault.
 * Decoration: the title beside it says what it is. `phone` is a phone's row, `lg` heads an open item.
 */
export function ItemTile({ row, size = "md" }: { row: Pick<ItemSummary, "kind" | "title" | "site">; size?: "md" | "phone" | "lg" }) {
  const name = row.title || row.site
  const letter = LETTERED.has(row.kind) ? letterOf(name) : ""
  const large = size === "lg"
  if (!letter && size === "md") return <IconTile icon={KIND_ICONS[row.kind] ?? "categories"} size="m" />
  return (
    <span
      data-slot="item-tile"
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center select-none",
        large ? "size-11 rounded-xl type-lead" : cn(size === "phone" ? "size-9" : "size-8", "rounded-lg type-ui-emphasis"),
        letter ? TINTS[tintOf(name)] : "bg-surface-selected text-text-body",
      )}
    >
      {/* The letter is generated content, as Unicron's InitialTile draws its own: the title beside it is the words. */}
      {letter ? <span className="before:content-[attr(data-letter)]" data-letter={letter} /> : <Icon name={KIND_ICONS[row.kind] ?? "categories"} />}
    </span>
  )
}
