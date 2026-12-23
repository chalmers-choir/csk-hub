import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { EmailMessage } from "../types"

export function magicLinkTemplate(url: string): Pick<EmailMessage, "subject" | "body"> {
  const privacyUrl = new URL(ROUTES.privacy, url)
  return {
    subject: "Activate your CSK account",
    body: `Read how CSK Hub handles your data before activating your account.\n\nPrivacy policy: ${privacyUrl}\n\nSet your password and activate your account here:\n\n${url}\n\nIf you did not expect this email, please ignore it.`
  }
}
