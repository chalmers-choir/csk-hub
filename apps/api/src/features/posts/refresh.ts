import { postPath } from "@csk-hub/shared/core/navigation/site"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import type { PostAttributes, PostAudienceTarget } from "@/core/authz/model"
import { matchesPostTarget } from "@/core/authz/post-audience"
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
  return users.map(({ id, role }) => ({
    actor: { userId: id, isAdmin: hasAdminRole(role) },
    relationships: {
      today,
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
 * Edits and republication stay silent so we never announce the same Post twice.
 * Use only the title. Group Posts hide authorship, and the server fixes push text
 * before the browser can translate Group labels, so we name neither author nor publisher.
 */
export async function queuePostPublication(
  tx: Transaction,
  publication: Publication,
  { title, publisherId }: { title: string; publisherId: string }
) {
  if (!getEnv().REDIS_URL) return
  const notified: string[] = []
  const refreshed: string[] = []
  for (const { actor, relationships } of await listActiveReaders(tx, [publication])) {
    const inAudience =
      publication.post.audienceAll ||
      publication.targets.some((target) => matchesPostTarget(actor, target, relationships))
    if (inAudience && actor.userId !== publisherId) notified.push(actor.userId)
    else if (inAudience || postPolicies["post.read"](actor, { ...publication, relationships }))
      refreshed.push(actor.userId)
  }
  await queueActivity(
    tx,
    notified,
    { ...change, toast: { title: { key: "newPost" }, description: title } },
    { body: title, href: postPath(publication.post.id) }
  )
  await queueActivity(tx, refreshed, change)
}
