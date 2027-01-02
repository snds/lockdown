import { useEffect, useState } from "react"

import { Button, Icon } from "@unicron/ui"

import { CardDisclosure, CardGroup, CardRow } from "@/components/card-rows"
import { useClient } from "@/core/client"
import type { Chosen, ImportFormatView } from "@/core/types"
import { ExportDialog } from "@/features/export/export-dialog"

import { ImportWizard } from "./import-wizard"
import { useImportDrop } from "./use-import-drop"

interface ImportExportSectionProps {
  onChanged: () => void
  onNotice: (text: string) => void
  /** The import's last step, Review: opens Health, where the duplicates review is. */
  onFindDuplicates?: () => void
}

/** The apps most people come from; the rest wait under Another app. */
const FIRST = ["1pux", "bitwarden", "lastpass"]

/** An app's name without its file's ending. */
const appName = (f: ImportFormatView) => f.name.replace(/\s*\((\.|credential)[^)]*\)$/, "")

/**
 * Settings → Import and export (the approved board, D1070): drop the old
 * app's file or choose it, how to get that file, and Export. The web vault
 * lists no such section: its client refuses both (brief W1).
 */
export function ImportExportSection({ onChanged, onNotice, onFindDuplicates }: ImportExportSectionProps) {
  const client = useClient()
  const [open, setOpen] = useState<"import" | "export" | null>(null)
  const [dropped, setDropped] = useState<Chosen | null>(null)
  const [formats, setFormats] = useState<ImportFormatView[]>([])
  const over = useImportDrop((file) => {
    if (open !== null) return
    setDropped(file)
    setOpen("import")
  })
  useEffect(() => {
    client.importFormats().then(setFormats).catch(() => setFormats([]))
  }, [client])
  const first = FIRST.flatMap((id) => formats.filter((f) => f.id === id))
  const rest = formats.filter((f) => !FIRST.includes(f.id))

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Import" className={`flex flex-col items-center gap-3.5 rounded-xl border border-dashed px-6 py-8 text-center ${over ? "border-text-body bg-surface-selected" : "border-line-strong bg-surface-raised"}`}>
        <span aria-hidden="true" className="flex text-text-secondary">
          <Icon name="download" size={24} />
        </span>
        <p className="type-title text-text-body">Drop a file from your old app</p>
        <p className="max-w-100 type-caption text-text-secondary">Lockdown works out which app it came from, and shows you what's inside before it keeps anything.</p>
        <Button
          onClick={() => {
            setDropped(null)
            setOpen("import")
          }}
        >
          Choose a file
        </Button>
      </section>
      {formats.length > 0 && (
        <CardGroup title="How to get the file">
          {first.map((f) => (
            <CardRow key={f.id} title={appName(f)} detail={f.how} />
          ))}
          {rest.length > 0 && (
            <CardDisclosure title="Another app" detail="Dashlane, Keeper, KeePass, Proton Pass, Enpass, authenticators, or a CSV">
              <dl className="flex flex-col gap-3">
                {rest.map((f) => (
                  <div key={f.id} className="flex flex-col gap-0.5">
                    <dt className="type-ui text-text-body">{appName(f)}</dt>
                    <dd className="type-caption text-text-secondary">{f.how}</dd>
                  </div>
                ))}
              </dl>
            </CardDisclosure>
          )}
        </CardGroup>
      )}
      <CardGroup title="Export">
        <CardRow
          title="Take a copy of your vault"
          detail="A backup, or a file another app can open"
          end={
            <Button variant="secondary" size="sm" onClick={() => setOpen("export")}>
              Export
            </Button>
          }
        />
      </CardGroup>
      <ImportWizard open={open === "import"} dropped={dropped} onClose={() => setOpen(null)} onImported={onChanged} onFindDuplicates={onFindDuplicates} />
      <ExportDialog open={open === "export"} onClose={() => setOpen(null)} onNotice={onNotice} />
    </div>
  )
}
