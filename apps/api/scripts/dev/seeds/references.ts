import { mentionLink } from "@csk-hub/shared/features/references"
import type { JSONContent } from "@tiptap/core"
import { and, asc, eq, isNull, or } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { event } from "@/core/db/schema/events"
import { post } from "@/core/db/schema/posts"
import type { SeedDatabase } from "./data"

export function textNode(text: string): JSONContent {
  return { type: "text", text }
}

export function linkNode(text: string, href: string): JSONContent {
  return { type: "text", text, marks: [{ type: "link", attrs: { href } }] }
}

export function paragraph(...content: JSONContent[]): JSONContent {
  return { type: "paragraph", content }
}

export async function demoMention(database: SeedDatabase, id: string) {
  const [member] = await database
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, id), or(eq(user.banned, false), isNull(user.banned))))
  return member ? linkNode("@", mentionLink(id)) : undefined
}

/** A standalone seed may run without the other fixtures, or after someone has edited their audience. */
export async function demoPostLink(database: SeedDatabase, id: string) {
  const [row] = await database
    .select({ id: post.id, membership: post.audienceMembership })
    .from(post)
    .where(and(eq(post.id, id), eq(post.status, "Published"), eq(post.audienceAll, true)))
  return row?.membership.active && row.membership.passive ? `/news/${row.id}` : undefined
}

export async function demoEventLink(database: SeedDatabase, title: string) {
  const [row] = await database
    .select({ id: event.id, membership: event.audienceMembership })
    .from(event)
    .where(and(eq(event.title, title), eq(event.status, "Published"), eq(event.audienceAll, true)))
    .orderBy(asc(event.startsAt))
    .limit(1)
  return row?.membership.active && row.membership.passive ? `/events/${row.id}` : undefined
}

/** Deliberately share a restricted fixture by its canonical URL, without copying its title into the Message. */
export async function privateDemoPostLink(database: SeedDatabase, id: string) {
  const [row] = await database
    .select({ id: post.id })
    .from(post)
    .where(and(eq(post.id, id), eq(post.status, "Published"), eq(post.audienceAll, false)))
  return row ? `/news/${row.id}` : undefined
}

export async function privateDemoEventLink(database: SeedDatabase, title: string) {
  const [row] = await database
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.title, title), eq(event.status, "Published"), eq(event.audienceAll, false)))
    .orderBy(asc(event.startsAt))
    .limit(1)
  return row ? `/events/${row.id}` : undefined
}
