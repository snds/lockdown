import { useRef, useState } from "react"

import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon } from "@unicron/ui"

import { describeError } from "@/core/client"
import { usePaper, usePrinting } from "@/features/paper/paper-client"
import { OnPaper } from "@/features/status/kit-paper"

import { useBridges, type EmergencySheet } from "./bridges-client"

/**
 * The emergency sheet (the approved Recovery board, D1071;
 * docs/plan/23-bridges.md §10): one page of where things are and what to do
 * if this computer is lost, the password forgotten or the server gone, with
 * blanks to fill in by hand. It holds no password, key or item. Print goes
 * through the host (docs/plan/38-mac-fixes.md §3) and prints the page
 * alone; for a PDF the core makes the sheet again and writes it only where
 * the person picks.
 */
function EmergencySheetViewer({ sheet, onClose }: { sheet: EmergencySheet | null; onClose: () => void }) {
  const paper = usePaper()
  const { print, printing } = usePrinting()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // It opens at its top, the dialog itself, named by its title (brief 4.0): not on Print.
  const viewerRef = useRef<HTMLDivElement>(null)
  const close = () => {
    setError(null)
    onClose()
  }
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await paper.saveSheetPdf?.()
    } catch (e) {
      setError(describeError(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog open={sheet !== null} onOpenChange={(o) => !o && close()}>
      {/* Printed alone: the app behind it, the vault included, stays off the paper (app-extension.css). */}
      <DialogContent data-print-page="" size="form" ref={viewerRef} initialFocus={viewerRef}>
        {sheet && (
          <>
            <DialogHeader data-print-hide="">
              <DialogTitle>Emergency sheet</DialogTitle>
            </DialogHeader>
            <OnPaper label="Emergency sheet">
              <div className="flex flex-col gap-5 p-6 print:p-0">
                <div className="flex flex-col gap-1">
                  <h2 className="type-title">{sheet.title}</h2>
                  <p className="type-body">{sheet.intro}</p>
                </div>
                {sheet.sections.map((s) => (
                  <section key={s.heading} className="flex flex-col gap-1">
                    <h3 className="type-ui">{s.heading}</h3>
                    {s.lines.map((l) => (
                      <p key={l} className="type-body">
                        {l}
                      </p>
                    ))}
                  </section>
                ))}
                {sheet.blanks.length > 0 && (
                  <section aria-label="To fill in by hand" className="flex flex-col gap-5">
                    {sheet.blanks.map((b) => (
                      <p key={b} className="type-ui rule-b pb-8">
                        {b}
                      </p>
                    ))}
                  </section>
                )}
              </div>
            </OnPaper>
            {error && (
              <p data-print-hide="" role="alert" className="type-caption text-critical-text">
                {error}
              </p>
            )}
            <DialogFooter data-print-hide="" sticky>
              {paper.saveSheetPdf && (
                <Button variant="secondary" loading={saving} onClick={() => void save()}>
                  <Icon name="download" /> Save as PDF
                </Button>
              )}
              <Button loading={printing} onClick={() => void print().catch((e) => setError(describeError(e)))}>
                Print
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Reads the sheet from the core and shows it. `null` where the host has no bridges client (the web vault). */
export function useEmergencySheet() {
  const bridges = useBridges()
  const [sheet, setSheet] = useState<EmergencySheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!bridges) return null
  const open = async () => {
    setBusy(true)
    setError(null)
    try {
      setSheet(await bridges.emergencySheet())
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }
  return { open: () => void open(), busy, error, viewer: <EmergencySheetViewer sheet={sheet} onClose={() => setSheet(null)} /> }
}
