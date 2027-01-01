// An item's letter tile, in the popup and the in-page menu: the same letter
// and the same tint the app gives it (apps/desktop/src/features/vault/
// item-tile.tsx), worked out from the title, never a site's icon: loading
// one would tell a server what is in the vault.

/** How many tints there are: Unicron's swatches 07 to 12. */
const TINTS = 6

/** The same title always takes the same tint, as in the app. */
export function tintOf(title: string): number {
  let sum = 0
  for (const c of title.toLowerCase()) sum = (sum * 31 + (c.codePointAt(0) ?? 0)) % 9973
  return sum % TINTS
}

/** The first letter or digit of a title; empty when it has none. */
export function letterOf(title: string): string {
  return (title.match(/[\p{L}\p{N}]/u)?.[0] ?? "").toUpperCase()
}
