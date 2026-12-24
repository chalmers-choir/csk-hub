import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "Falls die Schaltfläche nicht funktioniert, öffne diese Adresse:"
const unrequestedCode =
  "Falls du diesen Code nicht angefordert hast, kannst du diese E-Mail ignorieren. Gib den Code niemals weiter."

export const de: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Setze dein Passwort für ${app.name} zurück`,
    heading: "Wähle ein neues Passwort",
    paragraphs: [
      name ? `Hallo ${name},` : "Hallo,",
      `Jemand möchte dein Passwort für ${app.name} zurücksetzen. Der Link ist eine Stunde lang gültig.`
    ],
    action: { label: "Neues Passwort wählen", url, fallback },
    notes: ["Falls du das nicht warst, ignoriere diese E-Mail. Dein Passwort bleibt unverändert."]
  }),
  invitation: ({ url, privacyUrl }) => ({
    subject: `Aktiviere dein Konto bei ${app.name}`,
    heading: `Willkommen bei ${app.name}`,
    paragraphs: [
      `Du wurdest zu ${app.name} eingeladen, der digitalen Plattform von Chalmers Sångkör.`,
      "Wähle ein Passwort, um dein Konto zu aktivieren. Der Link ist sieben Tage lang gültig."
    ],
    action: { label: "Konto aktivieren", url, fallback },
    link: { label: `So geht ${app.name} mit deinen Daten um`, url: privacyUrl },
    notes: ["Falls du diese E-Mail nicht erwartet hast, kannst du sie ignorieren."]
  }),
  signInOtp: ({ otp }) => ({
    subject: `Dein Anmeldecode für ${app.name}`,
    heading: "Dein Anmeldecode",
    paragraphs: [`Gib diesen Code ein, um dich bei ${app.name} anzumelden. Er ist fünf Minuten lang gültig.`],
    code: otp,
    notes: [unrequestedCode]
  }),
  emailVerificationOtp: ({ otp }) => ({
    subject: `Bestätige deine E-Mail-Adresse für ${app.name}`,
    heading: "Dein Bestätigungscode",
    paragraphs: [
      `Gib diesen Code in ${app.name} ein, um deine E-Mail-Adresse zu bestätigen. Er ist fünf Minuten lang gültig.`
    ],
    code: otp,
    notes: [unrequestedCode]
  }),
  forgetPasswordOtp: ({ otp }) => ({
    subject: `Dein Code zum Zurücksetzen des Passworts für ${app.name}`,
    heading: "Setze dein Passwort zurück",
    paragraphs: ["Gib diesen Code ein, um ein neues Passwort zu wählen. Er ist fünf Minuten lang gültig."],
    code: otp,
    notes: [unrequestedCode]
  })
}
