import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { and, inArray } from "drizzle-orm"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { post, postContent } from "@/core/db/schema/posts"
import { referencedEvents } from "@/features/events"
import { getPostReadScope, publishedPostVisibility, joinContent } from "@/features/posts"

export type Selection = { posts: string[]; events: string[]; members: string[] }

export function resolveReferences(database: Database, userId: string, ids: Selection, locale: Locale = defaultLocale) {
  return authorizationForValidatedUser(database, userId).withCurrentRequest(
    async (access, tx) => {
      const actor = access.requirePermission({ action: "app.access" })
      const members = ids.members.length
        ? await tx
            .select({ id: user.id, name: user.name, username: user.username, banned: user.banned })
            .from(user)
            .where(inArray(user.id, ids.members))
        : []
      const events = ids.events.length ? await referencedEvents(tx, actor, ids.events) : []
      const posts = []
      if (ids.posts.length) {
        const { relationships } = await getPostReadScope(tx, access)
        const rows = await tx
          .select({
            id: post.id,
            title: postContent.title,
            locale: postContent.locale,
            originalLocale: post.originalLocale,
            publishedAt: post.publishedAt
          })
          .from(post)
          .innerJoin(postContent, joinContent(locale))
          .where(and(inArray(post.id, ids.posts), publishedPostVisibility(tx, actor, relationships)))
        for (const row of rows) if (row.publishedAt) posts.push({ ...row, publishedAt: row.publishedAt.toISOString() })
      }
      return {
        posts,
        events,
        members: members
          .filter((member) => !member.banned && access.can({ action: "member.read", context: { member } }))
          .map(({ id, name, username }) => ({ id, name, username }))
      }
    },
    database,
    { readOnly: true }
  )
}
