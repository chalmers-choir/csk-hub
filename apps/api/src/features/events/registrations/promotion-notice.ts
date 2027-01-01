import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { eventPath } from "@csk-hub/shared/core/navigation/site"
import type { Transaction } from "@/core/db"
import { groupUsersByLocale } from "@/core/preferences"
import { queueActivity } from "@/core/realtime/outbox"

const PUSH_TEXT: Record<Locale, string> = {
  en: "A place opened up and your registration is confirmed.",
  sv: "En plats har blivit ledig och din anmälan är bekräftad.",
  de: "Ein Platz ist frei geworden und deine Anmeldung ist bestätigt."
}

/** Tells waitlisted Users that they got a place. Names the Event and links to it, never their answers. */
export async function queuePromotionNotice(
  tx: Transaction,
  event: { id: string; title: string },
  promoted: { userId: string }[]
) {
  const byLocale = await groupUsersByLocale(
    tx,
    promoted.map(({ userId }) => userId)
  )
  for (const [locale, userIds] of byLocale) {
    await queueActivity(
      tx,
      userIds,
      { kind: "events.changed", toast: { title: { key: "registrationConfirmed" }, description: event.title } },
      { title: event.title, body: PUSH_TEXT[locale], href: eventPath(event.id) }
    )
  }
}
