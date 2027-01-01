import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { AppFrameColumn, AppFrameDetail, AppFrameInset, AppFrameList, EmptyState, useAppFrame, type IconName } from "@unicron/ui"

import { useDetailTopBarHandUp } from "@/app/detail-bottom-row"
import { NeedsYouSlot, UnderPageHead, useNeedsYouBlock } from "@/app/needs-you"
import { ScreenHead, useHasPageBar } from "@/app/page-head"
import { useShellRefresh } from "@/app/status"

interface MasterDetailProps {
  /**
   * The list's bar beside an open detail (the approved Vault board, D1054):
   * the title at the start, one control at the end, over a hairline. It stays
   * put while the rows scroll under it. Left out, the list has no bar.
   */
  bar?: ReactNode
  /** Header for the list pane: title, search, actions. */
  header: ReactNode
  /**
   * The screen's title, the one the list pane's header shows as its `h1`.
   * While a detail is pushed over the list (a phone, medium width) the list
   * and its header are hidden, so the detail carries the same title as a
   * heading only a screen reader reads: every width has one `h1` (design
   * review R18).
   */
  title: string
  list: ReactNode
  detail: ReactNode | null
  onBack: () => void
  /** Kept for callers; the redesign's "Nothing open." state draws no icon (cross-app decisions §9). */
  emptyIcon?: IconName
  emptyLabel: string
}

/**
 * The list → detail pattern, on unicron's frame columns. At the expanded
 * width the list stands beside the detail, with "Nothing open." until a
 * row is chosen. Narrower, the list is the screen and a chosen row pushes
 * its detail over it; the way back is the shell's (the phone's top bar, the
 * status line's leading slot at medium width), which the frame hands
 * `onBack`. Each column scrolls by itself.
 *
 * On a book-pose fold (a foldable held open like a book) the frame splits
 * list and detail at the hinge whatever the width, each in one half, and
 * "Nothing open." stands in the far half until a row is chosen (brief X6,
 * contract 5.1b #10). A phone on its side keeps the pushed detail; its bars
 * stand in the trailing column.
 *
 * A pushed detail on a phone hands its top-bar actions up with
 * `useDetailTopBar` and its bottom row with `useDetailBottomRow`
 * (`app/detail-bottom-row.tsx`).
 */
const DetailNeedsYouContext = createContext(false)

/**
 * The needs-you block inside an open detail, where the detail puts it: after
 * the item's title (Lockdown 8). Nothing outside a MasterDetail's detail, on
 * a phone (the strip says it there), or when nothing waits.
 */
export function WaitingInDetail() {
  const shows = useContext(DetailNeedsYouContext)
  if (!shows) return null
  return <NeedsYouSlot />
}

/** Where an open item puts its actions beside the list: the 48 px bar over the detail. Null where the detail is pushed. */
const DetailBarContext = createContext<HTMLElement | null>(null)

/**
 * The open item's actions, in the bar over the detail as the Vault board
 * draws it (D1056). Draws nothing where the detail is pushed: there the item
 * puts them by its title (`useHasDetailBar`). Draw it with no children while
 * the item opens, and the bar already has its height.
 */
export function DetailBar({ children }: { children?: ReactNode }) {
  const slot = useContext(DetailBarContext)
  return slot ? createPortal(<div className="flex h-12 items-center justify-end gap-1 px-3 rule-b">{children}</div>, slot) : null
}
export function useHasDetailBar(): boolean {
  return useContext(DetailBarContext) !== null
}

export function MasterDetail({ bar, header, title, list, detail, onBack, emptyLabel }: MasterDetailProps) {
  const frame = useAppFrame()
  // A pull down on the phone's list runs the place's refresh (brief 3.3); its plain path is "Check again".
  const refresh = useShellRefresh()
  const hasDetail = detail !== null
  // What waits on the person (brief X3) sits at the top of the main content column: the detail beside
  // the list, or the one column that shows where the detail is pushed. A phone shows the strip instead.
  const needsYou = useNeedsYouBlock()
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)
  const needsYouInDetail = frame.split || hasDetail
  return (
    <>
      {/* The sidebar runs edge to edge, so the frame keeps no gutters beside it: each column holds its own. */}
      <AppFrameList onRefresh={refresh} bleed>
        {bar && frame.split && <div className="sticky top-0 z-20 flex h-12 items-center justify-between gap-2 bg-surface-ground ps-5 pe-3 rule-b">{bar}</div>}
        <div className={frame.phone ? undefined : frame.split ? (bar ? "px-1.5 pt-1.5" : "px-3 pt-3") : "px-6 pt-6"}>
          {header}
          {needsYou && !needsYouInDetail && (
            <AppFrameInset>
              <NeedsYouSlot />
            </AppFrameInset>
          )}
          {list}
        </div>
      </AppFrameList>
      <AppFrameDetail open={hasDetail} onBack={onBack} bleed>
        {frame.split && <div ref={setBarSlot} data-detail-bar="" className="sticky top-0 z-20 bg-surface-ground empty:hidden" />}
        {/* With no detail open (a fold's far half), the block tops the column. An open item draws it
            itself, under the item's title, as Figma draws it (Lockdown 8): the title first says which
            login a request is about. */}
        <div className={frame.phone ? undefined : "max-w-170 px-8 pt-7 pb-10"}>
          {needsYou && needsYouInDetail && !hasDetail && (
            <AppFrameInset>
              <NeedsYouSlot />
            </AppFrameInset>
          )}
          {hasDetail ? (
            <DetailNeedsYouContext.Provider value={needsYou}>
              {!frame.split && <h1 className="sr-only">{title}</h1>}
              <DetailBarContext.Provider value={frame.split ? barSlot : null}>{detail}</DetailBarContext.Provider>
            </DetailNeedsYouContext.Provider>
          ) : (
            <AppFrameInset>
              <EmptyState overline={title} title="Nothing open." body={emptyLabel} />
            </AppFrameInset>
          )}
        </div>
      </AppFrameDetail>
    </>
  )
}

/**
 * A pushed screen's top-bar actions on a phone (brief 3.3): up to two
 * neutral `FloatButton`s (size `l`) after the small centred title, such as
 * Edit and More. Returns whether the top bar draws them, so the screen can
 * leave out its own buttons for the same actions; beside the list they stay
 * in the screen. Pass the same element while nothing about it changes.
 */
export function useDetailTopBar(actions: ReactNode): boolean {
  return useDetailTopBarHandUp(actions)
}

const EmbeddedContext = createContext(false)

/**
 * A screen shown inside another's frame (Devices, Recovery and Status as
 * Settings sections): the frame already names it, so its own head keeps its
 * actions and draws no second title.
 */
export function Embedded({ children }: { children: ReactNode }) {
  return (
    <EmbeddedContext.Provider value={true}>
      <div className="[--c-page-gutter-narrow:0px] [--c-page-gutter:0px]">{children}</div>
    </EmbeddedContext.Provider>
  )
}

/** A screen's head: its title as the `h1`, its actions at the end. The shell lays the place's switcher and chips over it where they apply. */
export function PaneHeader({ title, children }: { title: string; children?: ReactNode }) {
  const embedded = useContext(EmbeddedContext)
  if (embedded) return children ? <div className="flex flex-wrap items-center justify-end gap-2">{children}</div> : null
  return <ScreenHead title={title} actions={children} />
}

const PageBarContext = createContext<HTMLElement | null>(null)

/**
 * A page's own bar over its column (the approved Codes board, D1060): its
 * name at the start, its controls at the end, over a hairline that runs edge
 * to edge. It stays put while the page scrolls under it. `useHasPageBar`
 * says whether this width draws one; elsewhere the page has a `ScreenHead`.
 * `lead` names what the page is in ("Settings | Backups"): a label, not a link.
 */
export function PageBar({ lead, title, children }: { lead?: string; title: string; children?: ReactNode }) {
  const slot = useContext(PageBarContext)
  const bar = (
    <div data-page-bar="" className="flex h-12 items-center gap-3 ps-8 pe-4 rule-b">
      {lead && (
        <>
          <span className="text-base leading-5 font-medium text-text-secondary">{lead}</span>
          <span aria-hidden="true" className="h-4 w-px bg-line-strong" />
        </>
      )}
      <h1 className="min-w-0 flex-1 text-base leading-5 font-semibold text-text-body">{title}</h1>
      {children}
    </div>
  )
  return slot ? createPortal(bar, slot) : null
}

/**
 * A screen that is one column (Settings, Sharing, Health, Status): the
 * frame's content column, so it scrolls under the phone's chrome and stands
 * beside the sidebar like every other screen.
 */
export function PageColumn({ children }: { children: ReactNode }) {
  const refresh = useShellRefresh()
  const phone = useAppFrame().phone
  const bar = useHasPageBar()
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)
  return (
    <AppFrameColumn onRefresh={refresh}>
      {/* Pulled up over the column's own room at the top; a page without a bar leaves it empty, and it takes no space. */}
      {bar && <div ref={setBarSlot} className="sticky -top-8 z-20 -mt-8 mb-6 bg-surface-ground empty:hidden" />}
      {/* The column holds the page's gutter beside the edge-to-edge sidebar, and the frame keeps the phone's 16: a screen adds none of its own. */}
      <AppFrameInset>
        <div className={phone ? undefined : "px-8"}>
          {/* A page's needs-you block goes under its head (brief X3): the head draws it. */}
          <UnderPageHead>
            <PageBarContext.Provider value={barSlot}>
              <div className="[--c-page-gutter-narrow:0px] [--c-page-gutter:0px]">{children}</div>
            </PageBarContext.Provider>
          </UnderPageHead>
        </div>
      </AppFrameInset>
    </AppFrameColumn>
  )
}
