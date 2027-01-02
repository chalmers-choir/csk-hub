import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { eventPath, ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { Transaction } from "@/core/db"
import { groupUsersByLocale } from "@/core/preferences"
import { queueActivity } from "@/core/realtime/outbox"

const PROMOTED: Record<Locale, string> = {
  en: "A place opened up and your registration is confirmed.",
  sv: "En plats har blivit ledig och din anmälan är bekräftad.",
  de: "Ein Platz ist frei geworden und deine Anmeldung ist bestätigt."
}

const REMOVED: Record<Locale, string> = {
  en: "The organiser has removed your registration.",
  sv: "Arrangören har tagit bort din anmälan.",
  de: "Die Veranstalter haben deine Anmeldung entfernt."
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
      {
        kind: "events.changed",
        eventId: event.id,
        toast: { title: { key: "registrationConfirmed" }, description: event.title }
      },
      { title: event.title, body: PROMOTED[locale], href: eventPath(event.id) }
    )
  }
}

/** Tells someone that a manager took them off. It links to the calendar, as the Event may no longer be open to them. */
export async function queueRemovalNotice(tx: Transaction, event: { title: string }, userId: string) {
  for (const [locale, userIds] of await groupUsersByLocale(tx, [userId])) {
    await queueActivity(
      tx,
      userIds,
      { kind: "events.changed", toast: { title: { key: "registrationRemoved" }, description: event.title } },
      { title: event.title, body: REMOVED[locale], href: ROUTES.events }
    )
  }
}
