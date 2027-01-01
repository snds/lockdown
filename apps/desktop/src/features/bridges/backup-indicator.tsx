import { useEffect, useState } from "react"

import { useClient } from "@/core/client"
import type { AccountStatus } from "@/core/types"
import { ageWords } from "@/lib/format"

/** How often an open vault asks how backups went. */
export const BACKUP_LOOK_MS = 60_000

/** How the vault's own copies are doing. */
export interface Backups {
  /** The last one failed, in the core's words; null where all is well. */
  trouble: string | null
  /** When the last good one was, in seconds; null where backups are off or none was made yet. */
  last: number | null
}

const NONE: Backups = { trouble: null, last: null }

/**
 * Whether backups are on, when the last good one was and whether the last
 * one failed, read at unlock and every minute while the vault is open. A
 * failure feeds the critical Banner at the top of Items and of Settings →
 * Backups (brief X2 table 4, D754); the time feeds the sidebar's foot,
 * "Backed up an hour ago" (D1054). Both null where the host has no backups
 * (the web vault refuses the call).
 */
export function useBackups(open: boolean): Backups {
  const client = useClient()
  const [backups, setBackups] = useState<Backups>(NONE)
  useEffect(() => {
    if (!open) {
      setBackups(NONE)
      return
    }
    let live = true
    const look = () =>
      client
        .backupStatus()
        .then((s) => live && setBackups(s.enabled ? { trouble: s.last_error || null, last: s.last_success_at } : NONE))
        .catch(() => live && setBackups(NONE))
    void look()
    const t = window.setInterval(() => void look(), BACKUP_LOOK_MS)
    return () => {
      live = false
      window.clearInterval(t)
    }
  }, [client, open])
  return backups
}

/**
 * How the vault is kept, for the sidebar's foot: the last backup, or the
 * last sync where there is none. Nothing while backups fail (the Banner says
 * that) or where the vault has neither.
 */
export function keptWords({ trouble, last }: Backups, account: Pick<AccountStatus, "last_sync_at" | "local"> | null, nowSecs?: number): string | null {
  if (trouble) return null
  if (last) return `Backed up ${ageWords(last, nowSecs)}`
  return account?.last_sync_at && !account.local ? `Synced ${ageWords(account.last_sync_at, nowSecs)}` : null
}
