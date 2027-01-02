import { documentMentions } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { queueMentions } from "@/core/realtime/mentions"
import { postPath } from "@csk-hub/shared/core/navigation/site"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import type { PostAttributes, PostAudienceTarget } from "@/core/authz/model"
import { inPostAudience } from "@/core/authz/post-audience"
import { postPolicies } from "@/core/authz/post-policies"
import { getEnv } from "@/core/config/env"
import type { Transaction } from "@/core/db"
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

/**
 * Notify the audience except the publisher. Other readers get a plain refresh.
 * Edits only notify newly mentioned readers. Republication stays silent.
 * Use only the title. Group Posts hide authorship, and the server fixes push text
 * before the browser can translate Group labels, so we name neither author nor publisher.
 */
export async function queuePostPublication(
  tx: Transaction,
  publication: Publication,
  {
    title,
    publisherId,
    body,
    previous
  }: { title: string; publisherId: string; body: RichTextDocument; previous?: RichTextDocument }
) {
  if (!getEnv().REDIS_URL) return
  const mentions = documentMentions(body)
  mentions.delete(publisherId)
  for (const id of documentMentions(previous)) mentions.delete(id)
  if (previous && mentions.size === 0) return
  const mentioned: string[] = []
  const notified: string[] = []
  const refreshed: string[] = []
  for (const { actor, relationships } of await listActiveReaders(tx, [publication])) {
    const inAudience = inPostAudience(actor, publication, relationships)
    if (mentions.has(actor.userId) && postPolicies["post.read"](actor, { ...publication, relationships }))
      mentioned.push(actor.userId)
    else if (previous) continue
    else if (inAudience && actor.userId !== publisherId) notified.push(actor.userId)
    else if (inAudience || postPolicies["post.read"](actor, { ...publication, relationships }))
      refreshed.push(actor.userId)
  }
  await queueMentions(tx, mentioned, "posts.changed", publication.post.id)
  await queueActivity(
    tx,
    notified,
    { ...change, toast: { title: { key: "newPost" }, description: title } },
    { body: title, href: postPath(publication.post.id) }
  )
  await queueActivity(tx, refreshed, change)
}
