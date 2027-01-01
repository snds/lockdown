import { useState } from "react"

import { Button, Icon } from "@unicron/ui"

import { describeError, useClient } from "@/core/client"

import { useUpdateClient } from "./update-client"
import { useUpdates } from "./use-updates"

/**
 * An update, at the top of Settings (the approved Update banner board,
 * D1062; words D680, D688). Ready to install: one button restarts into it.
 * Out, but this copy can't replace itself: one button opens the release
 * page. Otherwise nothing. Settings → Updates says the rest, so this is not
 * drawn there.
 */
export function UpdateBanner() {
  const updates = useUpdateClient()
  const client = useClient()
  const status = useUpdates()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!updates || !status) return null
  const link = status.link
  const ready = status.state === "ready"
  if (!ready && !(status.state === "available" && link)) return null

  const act = () => {
    setBusy(true)
    setError(null)
    // The web view won't open a window itself; the shell opens the release page.
    const done: Promise<unknown> = ready ? updates.restart() : client.openSite(link as string)
    done.catch((e) => setError(describeError(e))).finally(() => setBusy(false))
  }

  return (
    <section aria-label="Update" className="flex flex-wrap items-start gap-x-3 gap-y-3 rounded-xl bg-surface-raised p-4 rule-box">
      <span className="pt-0.5 text-primary-text">
        <Icon name="download" size="sm" />
      </span>
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <p className="type-ui text-text-body">{ready ? "A new version is ready" : status.offered ? `Version ${status.offered} is out` : "A new version is out"}</p>
        <p className="type-caption text-text-secondary">
          {ready ? "Restarting locks Lockdown. If you wait, it updates when you quit." : (status.link_why ?? "This install needs a password or your package manager to update.")}
        </p>
        {error && (
          <p role="alert" className="type-caption text-critical-text">
            {error}
          </p>
        )}
      </div>
      <Button type="button" variant={ready ? "default" : "secondary"} loading={busy} onClick={act}>
        {ready ? "Restart to update" : "Get it from GitHub"}
      </Button>
    </section>
  )
}
