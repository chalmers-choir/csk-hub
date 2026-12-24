import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { de } from "./de"
import { en } from "./en"
import { sv } from "./sv"
import type { EmailTemplates } from "./types"

export const emailTemplates: Record<Locale, EmailTemplates> = { en, sv, de }
