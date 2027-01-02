import { useEffect, useRef, useState } from "react"

import { listen } from "@tauri-apps/api/event"

import type { Chosen } from "@/core/types"

/**
 * A file dragged over the window, and the one dropped on it (D1070). The
 * shell keeps the path and says a number and a name; this listens only
 * while Import is on screen.
 */
export function useImportDrop(onDrop: (file: Chosen) => void): boolean {
  const [over, setOver] = useState(false)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })
  useEffect(() => {
    const offs = [listen<boolean>("lockdown://import-dragging", (e) => setOver(e.payload)), listen<Chosen>("lockdown://import-dropped", (e) => drop.current(e.payload))]
    return () => {
      for (const off of offs) void off.then((f) => f())
    }
  }, [])
  return over
}
