import { documentMentions } from "@csk-hub/shared/features/references"
import { groupUsersByLocale } from "@/core/preferences"
import { localizedVariant, postVariants, type LocalizedPostContent, type PostVariant } from "./content"
import { queueMentions } from "@/core/realtime/mentions"
import { postPath } from "@csk-hub/shared/core/navigation/site"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { eq } from "drizzle-orm"
import type { PostAttributes, PostAudienceTarget } from "@/core/authz/model"
import { inPostAudience } from "@/core/authz/post-audience"
import { postPolicies } from "@/core/authz/post-policies"
import { getEnv } from "@/core/config/env"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { queueActivity, queuePublicActivity } from "@/core/realtime/outbox"
import { getPostRefreshFacts } from "@/features/org-structure"
import { listVoiceCapabilitiesByUser, lockVoiceCapabilityAudience } from "@/features/voice"

type Publication = { post: PostAttributes; targets: readonly PostAudienceTarget[] }

const change = { kind: "posts.changed" } as const

/** Every active User with the relationships the Post policies judge them by for these publications. */
async function listActiveReaders(tx: Transaction, publications: readonly Publication[]) {
  const { users, groups, memberships, positionAppointments, today } = await getPostRefreshFacts(tx)
  const membershipsByUser = Map.groupBy(memberships, ({ userId }) => userId)
  const appointmentsByUser = Map.groupBy(positionAppointments, ({ userId }) => userId)
  const hasCapabilities = publications.some(({ targets }) => targets.some(({ voiceCapability }) => voiceCapability))
  if (hasCapabilities) await lockVoiceCapabilityAudience(tx, "shared")
  const capabilities = hasCapabilities
    ? await listVoiceCapabilitiesByUser(
        tx,
        users.map(({ id }) => id)
      )
    : undefined
  return users.map(({ id, role, associationStatus }) => ({
    actor: { userId: id, isAdmin: hasAdminRole(role) },
    relationships: {
      today,
      associationStatus,
      voiceCapabilities: capabilities?.get(id),
      groups,
      memberships: membershipsByUser.get(id) ?? [],
      positionAppointments: appointmentsByUser.get(id) ?? []
    }
  }))
}

/** Queue one content-free refresh for each active reader of either version of a publication. */
export async function queuePostRefresh(tx: Transaction, ...publications: Publication[]) {
  if (!getEnv().REDIS_URL) return
  if (publications.some(({ post }) => post.audienceAll)) {
    await queuePublicActivity(tx, change)
    return
  }
  const readers = await listActiveReaders(tx, publications)
  await queueActivity(
    tx,
    readers
      .filter(({ actor, relationships }) =>
        publications.some((publication) => postPolicies["post.read"](actor, { ...publication, relationships }))
      )
      .map(({ actor }) => actor.userId),
    change
  )
}

/** The saved text of a publication, and the User who saved it. */
type Saved = LocalizedPostContent & { savedBy: string }

/**
 * Notify the audience of a first publication, except whoever published it. A mention replaces the ordinary
 * notification, and also reaches those who can read the Post without being in its audience. Other readers get a
 * plain refresh.
 * Use only the title. Group Posts hide authorship, and the server fixes push text
 * before the browser can translate Group labels, so we name neither author nor publisher.
 */
export async function queuePostPublication(tx: Transaction, publication: Publication, saved: Saved) {
  if (!getEnv().REDIS_URL) return
  const mentions = newMentions(publication, saved)
  const mentioned: string[] = []
  const notified: string[] = []
  const refreshed: string[] = []
  for (const { actor, relationships } of await listActiveReaders(tx, [publication])) {
    const { userId } = actor
    const inAudience = inPostAudience(actor, publication, relationships)
    const canRead = postPolicies["post.read"](actor, { ...publication, relationships })
    if (canRead && mentions.has(userId)) mentioned.push(userId)
    else if (inAudience && userId !== saved.savedBy) notified.push(userId)
    else if (inAudience || canRead) refreshed.push(userId)
  }
  await queuePostMentions(tx, mentioned, publication, saved)
  const recipientsByLocale =
    saved.translations.length && notified.length
      ? await groupUsersByLocale(tx, notified)
      : new Map([[saved.originalLocale, notified]])
  for (const [locale, recipients] of recipientsByLocale) {
    const title = localizedVariant(saved, locale).title
    await queueActivity(
      tx,
      recipients,
      { ...change, toast: { title: { key: "newPost" }, description: title } },
      { body: title, href: postPath(publication.post.id) }
    )
  }
  await queueActivity(tx, refreshed, change)
}

/** An edit notifies only the readers it newly mentions. Everyone who could read either version gets a refresh. */
export async function queuePostEdit(
  tx: Transaction,
  previous: Publication & { variants: PostVariant[] },
  publication: Publication,
  saved: Saved
) {
  if (!getEnv().REDIS_URL) return
  const mentions = newMentions(publication, saved, previous.variants)
  if (mentions.size > 0) {
    const mentioned = (await listActiveReaders(tx, [publication]))
      .filter(({ actor }) => mentions.has(actor.userId))
      .filter(({ actor, relationships }) => postPolicies["post.read"](actor, { ...publication, relationships }))
      .map(({ actor }) => actor.userId)
    await queuePostMentions(tx, mentioned, publication, saved)
  }
  await queuePostRefresh(tx, previous, publication)
}

/** Nobody is told about a mention they wrote, or about one in a Post of their own. */
function newMentions({ post }: Publication, saved: Saved, previous: PostVariant[] = []) {
  const mentions = new Set(postVariants(saved).flatMap(({ body }) => [...documentMentions(body)]))
  for (const { body } of previous) for (const userId of documentMentions(body)) mentions.delete(userId)
  const { savedBy } = saved
  mentions.delete(savedBy)
  if (post.authorId) mentions.delete(post.authorId)
  return mentions
}

async function queuePostMentions(tx: Transaction, readers: string[], { post }: Publication, saved: Saved) {
  if (readers.length === 0) return
  // An Admin may edit someone's personal Post, and a Group's Post never says who wrote it.
  const { savedBy } = saved
  const isOwnPersonalPost = post.publisherGroupId === null && post.authorId === savedBy
  const mentionedBy = isOwnPersonalPost ? await userName(tx, savedBy) : null
  await queueMentions(tx, readers, {
    kind: "posts.changed",
    title: (locale) => localizedVariant(saved, locale).title,
    href: postPath(post.id),
    mentionedBy
  })
}

async function userName(tx: Transaction, userId: string) {
  const [author] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId))
  return author?.name
}
