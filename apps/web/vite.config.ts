import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import type { Plugin } from "vite"
import { defineConfig } from "vitest/config"

import { protectedWords } from "../desktop/unicron-words.ts"
import { buildStamp } from "./build-stamp.ts"

const here = import.meta.dirname
const desktop = path.resolve(here, "../desktop/src")
const wasm = path.resolve(here, "wasm/lockdown_web.wasm")

/** The core module's SHA-384, baked into the worker, which checks it before compiling. */
function wasmHash(): string {
  if (!existsSync(wasm)) return ""
  return createHash("sha384").update(readFileSync(wasm)).digest("base64")
}

/**
 * Subresource Integrity on every script and stylesheet `index.html` names
 * (docs/plan/17-web-vault.md §6): the hash of each file as built, so a
 * file changed after the build (a cache, a proxy, a disk) is refused.
 */
function subresourceIntegrity(): Plugin {
  return {
    name: "lockdown-sri",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        const base = "/vault/"
        const integrity = (url: string): string | null => {
          if (!url.startsWith(base)) return null
          const file = bundle[url.slice(base.length)]
          if (!file) return null
          const bytes = file.type === "chunk" ? file.code : file.source
          return `sha384-${createHash("sha384").update(bytes).digest("base64")}`
        }
        return html.replace(/<(script|link)\b([^>]*?)\s(src|href)="([^"]+)"([^>]*)>/g, (tag, name: string, before: string, attr: string, url: string, after: string) => {
          const hash = integrity(url)
          if (!hash || tag.includes("integrity=")) return tag
          return `<${name}${before} ${attr}="${url}" integrity="${hash}"${after}>`
        })
      },
    },
  }
}

/**
 * Sonner (the toasts) writes its stylesheet into a `<style>` element when
 * it loads, which the web vault's Content Security Policy refuses (no
 * inline style). From unicron 1.0 the Toaster loads unicron's own copy of
 * sonner with that step taken out, and `@unicron/ui/styles` carries the
 * rules as a file, so nothing here imports `sonner` and this step has
 * nothing to do (docs/plan/62-unicron-1-0.md §5). It stays as the guard:
 * if any source imports `sonner` again, the build still drops the run-time
 * copy, and a sonner whose code no longer matches fails the build rather
 * than the page.
 */
function sonnerWithoutInlineStyle(): Plugin {
  return {
    name: "lockdown-sonner-no-inline-style",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]sonner[\\/]dist[\\/]index\.m?js$/.test(id)) return null
      const out = code.replace(/^__insertCSS\(".*"\);$/m, "")
      if (out === code) throw new Error("sonner no longer injects its CSS the way this build expects; check vite.config.ts")
      return { code: out, map: null }
    },
  }
}

if (process.env.NODE_ENV === "production" && !existsSync(wasm)) {
  throw new Error("apps/web/wasm/lockdown_web.wasm is missing: run `pnpm build:wasm` first")
}

export default defineConfig({
  base: "/vault/",
  // `buildStamp` runs once the files are written, so the id it makes covers
  // them as they are served (docs/plan/66-shared-feed.md §4).
  plugins: [sonnerWithoutInlineStyle(), protectedWords(), react(), tailwindcss(), subresourceIntegrity(), buildStamp()],
  define: {
    __LOCKDOWN_WASM_SHA384__: JSON.stringify(wasmHash()),
  },
  resolve: {
    alias: [
      // The desktop's views, reused as they are (`@/…` is their own alias).
      { find: /^@\//, replacement: `${desktop}/` },
      // The desktop's Tauri client is never used here; see src/tauri-stub.ts.
      { find: /^@tauri-apps\/api\/core$/, replacement: path.resolve(here, "src/tauri-stub.ts") },
    ],
    // One copy of each across this app, the desktop's sources and
    // @unicron/ui, resolved from here, or hooks and Base UI's contexts break.
    dedupe: ["react", "react-dom", "@base-ui/react", "@unicron/ui", "@unicron/tokens", "sonner", "next-themes"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Nothing inlined as a data: URL; every asset is a file under /vault/.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  worker: {
    format: "es",
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    css: false,
    server: { deps: { inline: [/@unicron\//] } },
  },
})
