import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "Om knappen inte fungerar, öppna den här adressen:"
const unrequestedCode = "Om du inte har bett om koden kan du bortse från det här mejlet. Dela aldrig koden med någon."

export const sv: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Återställ ditt lösenord till ${app.name}`,
    heading: "Välj ett nytt lösenord",
    paragraphs: [
      name ? `Hej ${name}!` : "Hej!",
      `Någon har bett om att återställa ditt lösenord till ${app.name}. Länken fungerar i en timme.`
    ],
    action: { label: "Välj ett nytt lösenord", url, fallback },
    notes: ["Om det inte var du kan du bortse från det här mejlet. Ditt lösenord ändras inte."]
  }),
  invitation: ({ url, privacyUrl }) => ({
    subject: `Aktivera ditt konto i ${app.name}`,
    heading: `Välkommen till ${app.name}`,
    paragraphs: [
      `Du är inbjuden till ${app.name}, Chalmers Sångkörs digitala samlingsplats.`,
      "Välj ett lösenord för att aktivera ditt konto. Länken fungerar i sju dagar."
    ],
    action: { label: "Aktivera ditt konto", url, fallback },
    link: { label: `Så hanterar ${app.name} dina uppgifter`, url: privacyUrl },
    // Someone being invited has no saved language yet, so gets this email whatever they read.
    english: `You have been invited to ${app.name}, the digital hub for Chalmers Sångkör. Open “Aktivera ditt konto” above to choose a password and activate your account. The link works for seven days.`,
    notes: ["Om du inte väntade dig det här mejlet kan du bortse från det."]
  }),
  signInOtp: ({ otp }) => ({
    subject: `Din inloggningskod till ${app.name}`,
    heading: "Din inloggningskod",
    paragraphs: [`Ange koden för att logga in i ${app.name}. Den fungerar i fem minuter.`],
    code: otp,
    notes: [unrequestedCode]
  }),
  emailVerificationOtp: ({ otp }) => ({
    subject: `Verifiera din e-postadress i ${app.name}`,
    heading: "Din verifieringskod",
    paragraphs: [`Ange koden i ${app.name} för att verifiera din e-postadress. Den fungerar i fem minuter.`],
    code: otp,
    notes: [unrequestedCode]
  }),
  forgetPasswordOtp: ({ otp }) => ({
    subject: `Din kod för att återställa lösenordet till ${app.name}`,
    heading: "Återställ ditt lösenord",
    paragraphs: ["Ange koden för att välja ett nytt lösenord. Den fungerar i fem minuter."],
    code: otp,
    notes: [unrequestedCode]
  })
}
