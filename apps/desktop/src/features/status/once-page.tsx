import { useRef, useState } from "react"

import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon } from "@unicron/ui"

import { describeError } from "@/core/client"
import { useCaptureProtect } from "@/features/hygiene/hygiene-client"
import { usePaper, usePrinting } from "@/features/paper/paper-client"

import { KitPaper } from "./kit-paper"

/** The kit page as the dialog holds it: decoded once by the caller, dropped on close. */
export interface ShownPage {
  title: string
  lines: string[]
  text: string | null
}

interface OncePageProps {
  page: ShownPage | null
  onClose: () => void
}

/**
 * The recovery kit, shown once (the approved Recovery board, D1071): one
 * sentence, the page on paper, and Print, Save as PDF, I have it.
 *
 * The caller decoded the bytes and zeroed them (`decodeAndWipe`); the
 * string lives in the caller's state only while this is open, and the
 * window is held out of screen captures meanwhile (D316). Lockdown keeps no
 * copy. Print goes through the host (docs/plan/38-mac-fixes.md §3) and the
 * page prints alone. "Save as PDF" sends the page back to the core, which
 * lays it out and writes it only where the person picks (§4); where the
 * host has no way to keep a file, the button is not there.
 */
export function OncePage({ page, onClose }: OncePageProps) {
  const open = page !== null
  const text = page?.text ?? null
  const paper = usePaper()
  const { print, printing } = usePrinting()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useCaptureProtect(open)
  // It opens at its top, the dialog itself, named by its title (brief 4.0): not at a control far down the page.
  const viewerRef = useRef<HTMLDivElement>(null)
  const save = async () => {
    if (!paper.saveKitPdf || !text) return
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      setSaved((await paper.saveKitPdf([], text)) === "saved")
    } catch (e) {
      setError(describeError(e))
    } finally {
      setSaving(false)
    }
  }
  const close = () => {
    setSaved(false)
    setError(null)
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} closeOnOutsideClick={false}>
      <DialogContent data-print-page="" size="form" ref={viewerRef} initialFocus={viewerRef}>
        <DialogHeader>
          <DialogTitle>{page?.title}</DialogTitle>
          <span data-print-hide="">
            <DialogDescription size="body">Shown once. Print it or save it, and keep it away from your devices.</DialogDescription>
          </span>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {text && <KitPaper text={text} />}
          {saved && (
            <p data-print-hide="" role="status" className="type-caption text-text-body">
              Saved. Move it off this computer, to a USB drive or paper.
            </p>
          )}
          {error && (
            <p data-print-hide="" role="alert" className="type-caption text-critical-text">
              {error}
            </p>
          )}
        </div>
        <DialogFooter data-print-hide="" sticky>
          <Button onClick={() => void print().catch((e) => setError(describeError(e)))} variant="secondary" loading={printing}>
            <Icon name="printer" /> Print
          </Button>
          {paper.saveKitPdf && text && (
            <Button onClick={() => void save()} variant="secondary" loading={saving}>
              <Icon name="download" /> Save as PDF
            </Button>
          )}
          <Button onClick={close}>I have it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
