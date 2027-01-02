import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import type { Transaction } from "@/core/db"
import { groupUsersByLocale } from "@/core/preferences"
import { queueActivity } from "./outbox"

const MENTIONED: Record<Locale, string> = {
  en: "You were mentioned",
  sv: "Du nämndes",
  de: "Du wurdest erwähnt"
}

const MENTIONED_BY: Record<Locale, (name: string) => string> = {
  en: (name) => `${name} mentioned you`,
  sv: (name) => `${name} nämnde dig`,
  de: (name) => `${name} hat dich erwähnt`
}

/** Leave out the name where the reader may not learn who wrote it. */
export function mentionNotice(locale: Locale, name?: string | null) {
  return name ? MENTIONED_BY[locale](name) : MENTIONED[locale]
}

/** Tells readers that a Post or an Event mentions them. The caller has checked that each may read it. */
export async function queueMentions(
  tx: Transaction,
  readers: string[],
  item: {
    kind: "posts.changed" | "events.changed"
    title: string | ((locale: Locale) => string)
    href: string
    mentionedBy?: string | null
  }
) {
  if (readers.length === 0) return
  const { kind, title, href, mentionedBy } = item
  for (const [locale, recipients] of await groupUsersByLocale(tx, readers)) {
    const body = mentionNotice(locale, mentionedBy)
    const localizedTitle = typeof title === "function" ? title(locale) : title
    await queueActivity(
      tx,
      recipients,
      { kind, toast: { title: body, description: localizedTitle } },
      { title: localizedTitle, body, href }
    )
  }
}
