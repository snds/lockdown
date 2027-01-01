import type { ReactNode } from "react"

/**
 * One line of text that fades out at the side when it is too long, with no
 * ellipsis (Sean's rule for every app). The room after the words is pulled
 * back, so words that fit never fade.
 */
export function FadeText({ children }: { children: ReactNode }) {
  return <span className="-me-6 inline-block max-w-[calc(100%+--spacing(6))] overflow-hidden pe-6 align-bottom whitespace-nowrap [mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)]">{children}</span>
}
