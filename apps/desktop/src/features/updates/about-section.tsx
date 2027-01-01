import { useState } from "react"

import { AutoCheckSwitch, FieldRow, FieldRowAction, UpdateStatusRow, type UpdateWords } from "@unicron/ui"

import { usePlaces } from "@/app/places"
import { describeError, useClient } from "@/core/client"
import type { Status } from "@/core/types"
import { MemoryRow } from "@/features/quick/quick-settings"
import { SettingsCard, useRowSize } from "@/features/settings/setting-rows"

import { useUpdateClient } from "./update-client"
import { useUpdates } from "./use-updates"

/** Lockdown's words where they differ from unicron's: the switch names what it checks. */
const WORDS: Partial<UpdateWords> = { autoCheck: "Check for updates automatically" }

/** A server address as a row shows it: its host. */
function hostOf(address: string): string {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

/**
 * Settings → Updates (brief T10, cross-app decisions §3;
 * docs/plan/60-auto-update.md §6, D1062): unicron's update rows
 * (`UpdateStatusRow`, `AutoCheckSwitch`): the version and channel, one status
 * line, "Check for updates", "Restart to update" once an update is ready,
 * "Reload app" otherwise, the release page when this copy can't replace
 * itself, and the switch for the automatic check. Not shown where the host
 * has no updater (the web vault).
 */
export function UpdatesSection() {
  const updates = useUpdateClient()
  const client = useClient()
  const status = useUpdates()
  const [error, setError] = useState<string | null>(null)
  if (!updates || !status) return null

  const run = (p: Promise<unknown>) => {
    setError(null)
    p.catch((e) => setError(describeError(e)))
  }

  return (
    <SettingsCard>
      <UpdateStatusRow
        status={status}
        appName="Lockdown"
        words={WORDS}
        onCheck={() => run(updates.check())}
        onRestart={() => run(updates.restart())}
        onReload={() => run(updates.reload())}
        // The web view won't open a window itself; the shell opens the release page.
        onOpenLink={(link) => run(client.openSite(link))}
        restartNote="Restarting locks Lockdown. Unlock it with your master password as usual."
        error={error}
      />
      <AutoCheckSwitch status={status} words={WORDS} onCheckedChange={(on) => run(updates.setAuto(on))} />
    </SettingsCard>
  )
}

/**
 * Settings → About: the version that runs, what the core keeps out of swap,
 * and the account's server. The server updates itself from its own admin
 * page (doc 61); the app has no reading of its version, so the row names
 * where to look.
 */
export function AboutSection({ status }: { status?: Status } = {}) {
  const updateStatus = useUpdates()
  const size = useRowSize()
  const { go } = usePlaces()
  const server = status?.account && !status.account.local ? status.account.server : null
  return (
    <SettingsCard>
      {updateStatus && (
        <FieldRow size={size} label="Version" action={<FieldRowAction onClick={() => go("settings-updates")}>Updates</FieldRowAction>}>
          {updateStatus.version}
        </FieldRow>
      )}
      {server && (
        <FieldRow
          size={size}
          label="Server"
          description="Your server checks for its own updates. Its operator updates it from its admin page."
          action={<FieldRowAction onClick={() => go("settings-server")}>Open</FieldRowAction>}
        >
          {hostOf(server)}
        </FieldRow>
      )}
      <MemoryRow />
    </SettingsCard>
  )
}
