import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { internalMember, internalPage, messageParts } from "@csk-hub/shared/features/references"
import { inArray } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { getUserPreferences } from "@/core/preferences"
import { mentionNotice } from "@/core/realtime/mentions"

const WORDS: Record<Locale, { unknownMember: string; posts: string; events: string; members: string }> = {
  en: { unknownMember: "Unknown member", posts: "[Post]", events: "[Event]", members: "[Profile]" },
  sv: { unknownMember: "Okänd medlem", posts: "[Inlägg]", events: "[Evenemang]", members: "[Profil]" },
  de: { unknownMember: "Unbekanntes Mitglied", posts: "[Beitrag]", events: "[Veranstaltung]", members: "[Profil]" }
}

/**
 * A Message as its notification shows it: that it mentions the reader, or its text with names and words in
 * place of IDs. The words for a link are the same whether or not the reader may open it.
 */
export async function readableMessage(
  database: Database,
  text: string,
  { readerId, authorName }: { readerId: string; authorName: string | null }
) {
  const parts = messageParts(text).map((part) => ({
    ...part,
    page: part.href ? internalPage(part.href, getEnv().APP_ORIGIN) : null,
    profile: part.href ? internalMember(part.href, getEnv().APP_ORIGIN) : null
  }))
  if (!parts.some(({ member, page, profile }) => member || page || profile)) return text

  const locale = (await getUserPreferences(database, readerId)).locale ?? defaultLocale
  const mentioned = parts.flatMap(({ member }) => member ?? [])
  if (mentioned.includes(readerId)) return mentionNotice(locale, authorName)

  const words = WORDS[locale]
  const names = await namesOf(database, mentioned)
  return parts
    .map(({ text: written, member, page, profile }) => {
      if (page) return words[page.kind]
      if (profile) return words.members
      if (!member) return written
      const name = names.get(member)
      return name ? `@${name}` : words.unknownMember
    })
    .join("")
}

async function namesOf(database: Database, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, string>()
  const members = await database
    .select({ id: user.id, name: user.name, username: user.username, banned: user.banned })
    .from(user)
    .where(inArray(user.id, userIds))
  return new Map(members.filter(({ banned }) => !banned).map(({ id, name, username }) => [id, username || name]))
}
