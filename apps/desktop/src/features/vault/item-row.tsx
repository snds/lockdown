import { Highlight, Icon, ListRow, SwipeRow, cn, useAppFrame } from "@unicron/ui"

import { FadeText } from "@/components/fade-text"
import { useCallback, useRef, type ReactNode } from "react"

import { useSettings } from "@/app/settings"
import type { ItemSummary } from "@/core/types"
import { useRowSwipe, type RowSwipeHandlers } from "@/features/organization/row-menu"

import { hostOf } from "./detail-model"
import { ItemTile } from "./item-tile"
import { rowLine } from "./list-model"

interface ItemRowProps {
  row: ItemSummary
  selected: boolean
  onSelect: (id: string) => void
  /**
   * Kept for callers. The row draws no copy button any more (brief V1, as
   * the frames draw it): copying from a list is ⌘K on a desktop, the
   * detail's COPY, and a phone row's swipe (`swipe`).
   */
  onCopy?: (row: ItemSummary) => void
  /** The row's menu: `DropdownMenuItem`s, behind its ⋯ named "More for {title}", the Menu key, Shift+F10 and a right click. */
  actions?: ReactNode
  /** The line under the title (`rowLine`); the row's own, in any view, when left out. */
  line?: string
  /** Why the row needs the person (`rowNeeds`): the amber dot at its end, said with the row. */
  needs?: string | null
  /** For a list that draws only the rows in view (brief X6): where this row sits in the whole list. */
  position?: { index: number; of: number }
  /**
   * A phone's list (brief V1, States / 01): the row swipes, with the
   * actions `swipeOffer` names. Every one of them is also at the top of
   * the row's menu (WCAG 2.5.7). Left out, the row does not swipe.
   */
  swipe?: RowSwipeHandlers | null
  /**
   * Search's words (brief X4): marked with unicron's Highlight in the title
   * and the line under it. Where only the site matched, the line is the site.
   * A protected item says nothing under its title, so only its title is marked.
   */
  highlight?: string
}

/**
 * One row of an item list (the approved Vault board, D1054): the item's
 * tile, its title with a star for a favorite, and one line of plain facts
 * under it. At the end, only the amber dot of an item that needs the
 * person. The title is the row's one button: it opens the item; the ⋯ that
 * shows over the row's end is a separate control.
 */
export function ItemRow({ row, selected, onSelect, actions, line, needs = null, position, swipe = null, highlight }: ItemRowProps) {
  const { settings } = useSettings()
  const phone = useAppFrame().phone
  const item = useRef<HTMLLIElement>(null)
  // MORE opens the row's own menu, as its right click does. After the tap's own events, when the row has closed.
  const openMenu = useCallback(() => {
    window.setTimeout(() => {
      item.current?.querySelector('[data-slot="swipe-row-content"] > *')?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    }, 0)
  }, [])
  const swipes = useRowSwipe(row, swipe, openMenu)
  const title = row.title || row.site || row.id
  const mark = highlight?.trim() || undefined
  const own = line ?? rowLine(row, { view: "all" })
  // The row was found by its site, which its line doesn't show: say the site, so the match is on screen.
  const host = row.site ? hostOf(row.site) : ""
  const has = (words: string) => mark !== undefined && words.toLowerCase().includes(mark.toLowerCase())
  // A phone has no hover to say why the dot is there, so its line does (D1065).
  const why = phone && needs && mark === undefined ? needs.charAt(0).toUpperCase() + needs.slice(1) : null
  const words = why ?? (!row.crown_jewel && !has(title) && !has(own) && has(host) ? host : own)
  const posinset = position ? position.index + 1 : undefined
  const listRow = (
    <ListRow
      layout="inline"
      metaStyle="plain"
      size="compact"
      // 56 as the board draws it, 48 at the compact density; 68 on a phone (D1065).
      className={cn("rounded-lg", phone ? "min-h-17" : settings.density === "compact" && "min-h-12 py-1")}
      render={swipes ? <div /> : <li aria-posinset={posinset} aria-setsize={position?.of} />}
      selected={selected}
      onClick={() => onSelect(row.id)}
      title={
        <FadeText>
          <span className="font-medium">{mark ? <Highlight text={title} query={mark} /> : title}</span>
        </FadeText>
      }
      leading={<ItemTile row={row} size={phone ? "phone" : "md"} />}
      marks={row.favourite ? <Icon name="star--filled" size="sm" label="Favorite" /> : undefined}
      meta={
        row.crown_jewel && !why ? (
          <span className="inline-flex items-center gap-1">
            <Icon name="locked" size={12} />
            {words}
          </span>
        ) : mark ? (
          <Highlight text={words} query={mark} />
        ) : (
          words
        )
      }
      status={needs ? <NeedsDot why={needs} /> : undefined}
      menu={actions}
      menuLabel="More for"
    />
  )
  if (!swipes) return listRow
  // The list item holds the swipe; the row inside it is the same ListRow.
  return (
    <li ref={item} aria-posinset={posinset} aria-setsize={position?.of}>
      <SwipeRow leading={swipes.leading} trailing={swipes.trailing}>
        {listRow}
      </SwipeRow>
    </li>
  )
}

/** The amber dot of a row that needs the person, with the reason in words for a screen reader and on hover. */
function NeedsDot({ why }: { why: string }) {
  return (
    <span className="flex h-5 items-center self-center" title={`Needs you: ${why}`}>
      <span aria-hidden="true" className="size-2 rounded-full bg-needs-you-fill" />
      <span className="sr-only">Needs you: {why}</span>
    </span>
  )
}
