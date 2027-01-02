/**
 * Lockdown calls a crown jewel "Protected" (docs/plan/94-unicron-2.md,
 * D1066). unicron's crown-jewel part writes its own words ("Crown jewel:
 * Ledger", "What crown jewel means") and takes no label, so the desktop,
 * the web vault and the review build swap them as they bundle that one
 * file. Names in its code ("crown-jewel", `CrownJewel`) are left alone.
 * Once unicron takes the word as a prop, or changes it, there is nothing
 * left to swap: the build then fails here, and this file goes.
 *
 * No import of vite's types: the web vault and the review build install
 * only their own packages, so this folder may have none to read.
 */
export function protectedWords() {
  return {
    name: "lockdown-protected-words",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (!/[\\/]@unicron[\\/]ui[\\/]dist[\\/]components[\\/]security[\\/]crown-jewel\.js$/.test(id.split("?")[0]!)) return null
      const out = code.replaceAll("Crown jewel", "Protected").replaceAll("crown jewel", "protected")
      if (out === code) throw new Error("unicron's crown-jewel part no longer says \"crown jewel\"; remove apps/desktop/unicron-words.ts")
      return { code: out, map: null }
    },
  }
}
