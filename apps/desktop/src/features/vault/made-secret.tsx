import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Button, FieldLabel } from "@unicron/ui"
import { SecretField, type SecretFieldReferenceHost } from "@unicron/ui/security/secret-field"

import { useLocked } from "@/app/locked"
import { useSettings } from "@/app/settings"
import { describeError, useClient } from "@/core/client"
import type { Recipe } from "@/core/types"
import { protectFor, useHygieneClient } from "@/features/hygiene/hygiene-client"

import { GeneratorPicker, useGeneratorPreview } from "./generator-options"

interface MadeSecretProps {
  id: string
  label: string
  recipe: Recipe
  /** The person's own options, rather than the field's usual rule. */
  custom: boolean
  /** The login's first website and its own password rules (D236). */
  site?: { url?: string; rule?: string }
  /** The number of the one the core keeps for this form, or none while it makes one. */
  made: number | undefined
  onMade: (made: number | undefined) => void
  onRecipe: (recipe: Recipe | undefined) => void
  /** Leave the made one: type one instead, or keep the one the item has. */
  leave: { label: string; onClick: () => void }
  discard?: React.ReactNode
}

/**
 * A password the core made and keeps while the form is open (D1058). This
 * window has its number only; the value comes when the person shows it, by
 * their Reveal setting, and goes again with Hide, after its time, or on
 * lock. Copy never brings it here on the desktop (D112). Other options, or
 * a website with rules of its own, make a new one.
 */
export function MadeSecret({ id, label, recipe, custom, site, made, onMade, onRecipe, leave, discard }: MadeSecretProps) {
  const client = useClient()
  const { settings } = useSettings()
  const locked = useLocked()
  const hygiene = useHygieneClient()
  const [picking, setPicking] = useState(false)
  const [round, setRound] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const { preview, error } = useGeneratorPreview(recipe, site?.url, site?.rule)
  const name = label.toLowerCase()

  // What it is made from. Typing a website makes nothing new until the site turns out to have rules.
  const from = preview ? JSON.stringify({ recipe, rule: preview.site?.rule }) : null
  const tell = useRef(onMade)
  useEffect(() => {
    tell.current = onMade
  })
  useEffect(() => {
    // A lock wipes what the core kept; the next one is made once it is open again.
    if (from === null || locked) return
    let live = true
    let mine: number | undefined
    const { recipe: of, rule } = JSON.parse(from) as { recipe: Recipe; rule?: string }
    client
      .makeSecret(of, undefined, rule)
      .then((m) => {
        if (!live) return void client.dropMade(m.made).catch(() => {})
        mine = m.made
        setFailed(null)
        tell.current(m.made)
      })
      .catch((e) => live && setFailed(describeError(e)))
    return () => {
      live = false
      tell.current(undefined)
      if (mine !== undefined) client.dropMade(mine).catch(() => {})
    }
  }, [client, from, round, locked])

  const getSecret = useCallback(async () => {
    if (made === undefined) throw new Error("Not made yet")
    const bytes = await client.madeSecret(made)
    // A reveal keeps the window out of screen captures for its lifetime, as a saved one does.
    protectFor(hygiene)
    return bytes
  }, [client, hygiene, made])
  const lastCopy = useRef<number | null>(null)
  const host = useMemo<SecretFieldReferenceHost>(
    () => ({
      copyRef: async () => {
        if (made === undefined) throw new Error("Not made yet")
        const { copy } = await client.copyMade(made, settings.clipboard_clear_secs)
        lastCopy.current = copy
        return { hash: String(copy) }
      },
      clear: async () => {
        if (lastCopy.current !== null) await client.clipboardClear(lastCopy.current)
      },
      clipboardHolds: (hash) => {
        const copy = Number(hash)
        return Number.isSafeInteger(copy) ? client.clipboardHolds(copy) : Promise.resolve(false)
      },
    }),
    [client, made, settings.clipboard_clear_secs],
  )

  const trouble = failed ?? error
  const rules = preview?.site ? (preview.site.source === "saved" ? " This login's own rules apply." : ` ${preview.site.host}'s rules apply.`) : ""
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <FieldLabel aria-hidden="true">{label}</FieldLabel>
      <div className="flex items-center gap-2">
        {/* The Text Field's box, as tall as its neighbours: the row's own padding is taken back. */}
        <div className="flex min-h-control-m min-w-0 flex-1 items-center rounded bg-surface-raised px-2.5 rule-box pointer-coarse:min-h-touch-min *:-my-3 *:w-full [&_[data-slot=secret-field-label]]:sr-only">
          {/* A new one starts hidden: the field is its own for each number. */}
          <SecretField
            key={made ?? "none"}
            id={id}
            label={label}
            size="default"
            getSecret={getSecret}
            host={host}
            revealMode={settings.reveal}
            clipboardTimer={settings.clipboard_clear_secs}
            locked={locked || made === undefined}
            errorText={(e) => describeError(e)}
          />
        </div>
        <Button type="button" variant="secondary" aria-label={`Generate ${name}`} onClick={() => setRound((n) => n + 1)}>
          Generate
        </Button>
        {discard}
      </div>
      <p className="type-caption text-text-secondary">
        {trouble ? (
          <span role="alert" className="text-critical-text">
            {trouble}
          </span>
        ) : preview ? (
          `${preview.words}.${preview.strength === "strong" ? "" : ` ${preview.strength === "weak" ? "Weak" : "Fair"}.`}${rules}`
        ) : (
          "Making one…"
        )}{" "}
        <GeneratorPicker
          id={`${id}-gen`}
          open={picking}
          onOpenChange={setPicking}
          label={label}
          trigger={
            <Button type="button" variant="link" size="inline" aria-label={`Change ${name} options`}>
              Change
            </Button>
          }
          recipe={recipe}
          onChange={onRecipe}
          onUsualRule={custom ? () => onRecipe(undefined) : undefined}
          url={site?.url}
          rule={site?.rule}
        />
        <span aria-hidden="true"> · </span>
        <Button type="button" variant="link" size="inline" onClick={leave.onClick}>
          {leave.label}
        </Button>
      </p>
    </div>
  )
}
