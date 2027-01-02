import { internalPage } from "@csk-hub/shared/features/references"
import { getEnv } from "@/core/config/env"
import { getUserPreferences } from "@/core/preferences"
import type { ActivityDeliveryPolicy } from "@/core/realtime/delivery-access"
import { conversationActivityPolicy } from "@/features/messaging/activity"
import { resolveReferences } from "@/features/references"

export const activityPolicy: ActivityDeliveryPolicy = {
  ...conversationActivityPolicy,
  async withContent(database, delivery) {
    // Apply the current choice at delivery, not enqueue, and keep the invalidation even when the alert is off.
    // Do not read preferences for changes that never notify, or decrypt an opted-out Message.
    const { kind, toast } = delivery.change
    const preference = kind === "message.created" ? "notifyMessages" : kind === "posts.changed" ? "notifyPosts" : null
    if (preference && (toast || delivery.body)) {
      const preferences = await getUserPreferences(database, delivery.userId)
      if (!preferences[preference])
        return { ...delivery, body: null, title: null, href: null, change: { ...delivery.change, toast: undefined } }
    }
    return conversationActivityPolicy.withContent(database, delivery)
  },
  async canDeliver(database, delivery) {
    // Plain invalidations also go to former readers, so they can remove stale content.
    if (delivery.href && (delivery.change.kind === "posts.changed" || delivery.change.kind === "events.changed")) {
      const page = internalPage(delivery.href, getEnv().APP_ORIGIN)
      if (page) {
        const ids = { posts: [] as string[], events: [] as string[], members: [] }
        ids[page.kind].push(page.id)
        const visible = await resolveReferences(database, delivery.userId, ids)
        return visible[page.kind].length > 0
      }
    }
    return conversationActivityPolicy.canDeliver(database, delivery)
  }
}
