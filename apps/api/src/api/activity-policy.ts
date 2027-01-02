import { internalPage } from "@csk-hub/shared/features/references"
import { getEnv } from "@/core/config/env"
import type { ActivityDeliveryPolicy } from "@/core/realtime/delivery-access"
import { conversationActivityPolicy } from "@/features/messaging/activity"
import { resolveReferences } from "@/features/references"

export const activityPolicy: ActivityDeliveryPolicy = {
  ...conversationActivityPolicy,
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
