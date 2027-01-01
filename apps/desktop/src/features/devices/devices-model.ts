import type { IconProps } from "@unicron/ui"

import type { DeviceInfo, Finding } from "@/core/types"
import type { SessionView } from "@/features/sessions/live-client"

const PLATFORMS: Record<string, string> = {
  macos: "macOS",
  ios: "iOS",
  ipados: "iPadOS",
  windows: "Windows",
  linux: "Linux",
  android: "Android",
}

/** A platform as people write it: "macos" → "macOS" (brief T2). Anything else as it came. */
export function platformName(platform: string): string {
  return PLATFORMS[platform.toLowerCase()] ?? platform
}

/** When a device was last used: its newest session's last use, or null when it has none live. */
export function lastUse(device: DeviceInfo, sessions: SessionView[] | null | undefined): number | null {
  let last: number | null = null
  for (const s of sessions ?? []) if (s.device_id === device.id && (last === null || s.last_seen > last)) last = s.last_seen
  return last
}

/** The mark beside a device: a phone, a laptop or a computer. */
export function deviceIcon(platform: string): IconProps["name"] {
  switch (platform.toLowerCase()) {
    case "ios":
    case "ipados":
    case "android":
      return "mobile"
    case "windows":
      return "screen"
    default:
      return "laptop"
  }
}

/** The account's alert that a device signed in for the first time, for each device that has one still open. */
export function newDevices(findings: readonly Finding[] | undefined): Map<string, Finding> {
  const out = new Map<string, Finding>()
  for (const f of findings ?? []) if (f.kind === "new_sign_in" && f.device_id && f.alert !== null) out.set(f.device_id, f)
  return out
}
