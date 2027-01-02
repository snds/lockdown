import { useEffect, useState } from "react"

import { Button, ToggleRow } from "@unicron/ui"

import { useGate } from "@/app/gate"
import { CardRow } from "@/components/card-rows"
import { describeError } from "@/core/client"
import type { ItemSummary } from "@/core/types"
import { useDepthClient } from "@/features/depth/depth-client"

import { stayOutLine } from "./emergency-model"

/**
 * The protected items in the vaults picked (D1072). Each stays out of
 * emergency access until its own switch puts it in, which asks first. The
 * switch is the item's (docs/plan/29-high-risk.md), so it counts for every
 * emergency contact who can open its vault.
 */
export function ProtectedItems({ items }: { items: ItemSummary[] }) {
  const depth = useDepthClient()
  const gate = useGate()
  const [choosing, setChoosing] = useState(false)
  const [included, setIncluded] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ids = items.map((i) => i.id).join(" ")
  useEffect(() => {
    if (!depth || !ids) return
    let live = true
    // One that can't be read counts as out, which is how the core treats it too.
    void Promise.all(ids.split(" ").map((id) => depth.legacyOptIn(id).then((on) => [id, on] as const, () => [id, false] as const))).then((all) => live && setIncluded(Object.fromEntries(all)))
    return () => {
      live = false
    }
  }, [depth, ids])

  const line = stayOutLine(items.length, items.filter((i) => included[i.id]).length)
  if (!depth || !line) return null
  const change = async (id: string, on: boolean) => {
    setBusy(id)
    setError(null)
    try {
      await gate.run((g) => depth.setLegacyOptIn(id, on, g))
      setIncluded((all) => ({ ...all, [id]: on }))
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <>
      <CardRow
        icon="locked"
        title={line}
        detail={choosing ? "Any you turn on go to all your emergency contacts" : undefined}
        end={
          <Button type="button" variant="secondary" size="sm" aria-expanded={choosing} onClick={() => setChoosing((c) => !c)}>
            {choosing ? "Done" : "Choose"}
          </Button>
        }
      />
      {choosing && (
        <div className="flex flex-col px-4">
          {items.map((i) => (
            <ToggleRow key={i.id} label={i.title} checked={included[i.id] ?? false} disabled={busy !== null} onCheckedChange={(on) => void change(i.id, on)} />
          ))}
          {error && (
            <p role="alert" className="pb-3 type-caption text-critical-text">
              {error}
            </p>
          )}
        </div>
      )}
    </>
  )
}
