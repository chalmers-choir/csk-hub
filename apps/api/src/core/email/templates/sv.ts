import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "Om knappen inte fungerar, öppna den här adressen:"
export const sv: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Välj ditt lösenord till ${app.name}`,
    heading: "Välj ditt lösenord",
    paragraphs: [
      name ? `Hej ${name}!` : "Hej!",
      "Du har blivit inbjuden till CSK Hub eller bett om att återställa ditt lösenord. Länken fungerar i en timme.",
      "Om länken har gått ut kan du välja ”Glömt lösenordet?” på inloggningssidan för att få en ny."
    ],
    action: { label: "Välj ett nytt lösenord", url, fallback },
    english:
      "You have been invited to CSK Hub or requested a password reset. Open the link to choose your password. The link works for one hour. If the link has expired, choose “Forgot your password?” on the sign-in page to request a new one.",
    notes: ["Om det inte var du kan du bortse från det här mejlet. Ditt lösenord ändras inte."]
  }),
  emailVerification: ({ url }) => ({
    subject: `Verifiera din e-postadress · ${app.name}`,
    heading: "Verifiera din e-postadress",
    paragraphs: ["Öppna länken för att verifiera din e-postadress. Den fungerar i fem minuter."],
    action: { label: "Verifiera e-postadress", url, fallback },
    notes: ["Om du inte bad om detta kan du bortse från mejlet."]
  })
}
