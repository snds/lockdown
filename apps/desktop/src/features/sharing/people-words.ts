import type { Access, VaultView } from "@/core/types"
import { countName } from "@/lib/format"

import type { SharingOverview } from "./sharing-client"

const CAN: Record<Access, string> = { "fill-only": "can fill", view: "can view", edit: "can edit", manage: "can manage" }

/**
 * The line under a person (the approved Sharing board, D1061): what they can
 * open and do, then what else they are to you. Someone waiting to be let
 * back in says so first after that.
 */
export function personLine(account: string, login: string, o: SharingOverview, vaults: readonly VaultView[]): string {
  const parts: string[] = []
  const shared = o.vaults.flatMap((v) => {
    const member = v.members.find((m) => m.account_id === account)
    return member ? [{ name: vaults.find((x) => x.id === v.vault_id)?.name ?? "A vault", right: member.right }] : []
  })
  if (shared.length === 1) parts.push(`${shared[0]!.name}, ${CAN[shared[0]!.right]}`)
  else if (shared.length > 1) parts.push(countName(shared.length, "vault"))
  const items = o.sent.filter((s) => s.login === login).length
  if (items) parts.push(countName(items, "item"))
  if (o.emergency.some((g) => g.mine && g.other === login && !["declined", "revoked"].includes(g.state))) parts.push("Emergency contact")
  if (o.resets?.some((r) => r.account_id === account)) parts.push("Waiting for you to let them back in")
  return parts.join(" · ") || "Nothing shared with them yet"
}
