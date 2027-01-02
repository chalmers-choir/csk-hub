import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { eventPath, postPath } from "@csk-hub/shared/core/navigation/site"
import type { Transaction } from "@/core/db"
import { groupUsersByLocale } from "@/core/preferences"
import { queueActivity } from "./outbox"

export const mentionNotice: Record<Locale, string> = {
  en: "You were mentioned",
  sv: "Du har blivit omnämnd",
  de: "Du wurdest erwähnt"
}

export async function queueMentions(
  tx: Transaction,
  readers: string[],
  kind: "posts.changed" | "events.changed",
  id: string
) {
  if (!readers.length) return
  const href = kind === "posts.changed" ? postPath(id) : eventPath(id)
  for (const [locale, recipients] of await groupUsersByLocale(tx, readers)) {
    const title = mentionNotice[locale]
    await queueActivity(tx, recipients, { kind, toast: { title } }, { href, body: title })
  }
}
