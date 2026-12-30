import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "Falls die Schaltfläche nicht funktioniert, öffne diese Adresse:"
export const de: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Wähle dein Passwort für ${app.name}`,
    heading: "Wähle dein Passwort",
    paragraphs: [
      name ? `Hallo ${name},` : "Hallo,",
      "Du wurdest zu CSK Hub eingeladen oder hast ein neues Passwort angefordert. Der Link ist eine Stunde lang gültig.",
      "Wenn der Link abgelaufen ist, wähle „Passwort vergessen?“ auf der Anmeldeseite, um einen neuen anzufordern."
    ],
    action: { label: "Neues Passwort wählen", url, fallback },
    notes: ["Falls du das nicht warst, ignoriere diese E-Mail. Dein Passwort bleibt unverändert."]
  }),
  emailVerification: ({ url }) => ({
    subject: `Bestätige deine E-Mail-Adresse · ${app.name}`,
    heading: "Bestätige deine E-Mail-Adresse",
    paragraphs: ["Öffne diesen Link, um deine E-Mail-Adresse zu bestätigen. Er ist fünf Minuten lang gültig."],
    action: { label: "E-Mail bestätigen", url, fallback },
    notes: ["Falls du dies nicht angefordert hast, ignoriere diese E-Mail."]
  })
}
