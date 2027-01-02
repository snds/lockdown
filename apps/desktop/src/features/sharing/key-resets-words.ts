/**
 * The words around the owner's question about someone who reset their
 * account (docs/plan/55-member-key-change.md, brief X3 row 6). The question
 * itself is the core's (`KeyResetView.words`, D634).
 */

/** The needs-you's overline. */
export const RESET_TITLE = "Waiting on you"

/** What yes means, so nobody says it by reflex: under the person's row in People while they wait. */
export const RESET_HINT = "Say yes if you know they did. Until then, what you share with them stays closed to them."

/** The same for someone whose keys changed (D1068); what waits comes first, in the core's words. */
export function changeHint(waiting: string): string {
  const why = "Accept if you know they got a new device."
  return waiting ? `${waiting} ${why}` : why
}

/** What the screen says once their new keys are accepted. */
export function acceptedNotice(login: string): string {
  return `${login}'s changes are in`
}

/** What the screen says once someone is let back in. */
export function letBackInNotice(login: string): string {
  return `${login} can open what you share with them again`
}
