import type { Hono, Schema } from "hono"
import { type ApiEnv, createRouter } from "@/core/http"
import { createRealtimeRouter, type RealtimeRouterOptions } from "@/core/realtime/http"
import { accountRouter } from "@/features/account/http"
import { applicationsRouter } from "@/features/applications/http"
import { changeLogRouter } from "@/features/change-log/http"
import { eventsRouter } from "@/features/events/http"
import { memberHistoryRouter } from "@/features/member-history/http"
import { avatarRouter, membersRouter } from "@/features/members/http"
import { activityPolicy } from "./activity-policy"
import { messagingRouter } from "@/features/messaging/http"
import { broadcastsRouter } from "@/features/notification-broadcast/http"
import { oauthConsentRouter, oidcClientAdministrationRouter } from "@/features/oidc-clients/http"
import { orgStructureRouter } from "@/features/org-structure/http"
import { postsRouter } from "@/features/posts/http"
import { referencesRouter } from "@/features/references/http"
import { currentActorRouter } from "@/features/session/http"
import { contentPhotosRouter } from "./content-photos"
import { usersRouter } from "@/features/user-management/http"

/** Where the application routes are mounted. */
export const APPLICATION_API_PREFIX = "/api/v1"
/** Where the realtime router is mounted: paths fixed by the browser's EventSource. */
export const REALTIME_PREFIX = "/api/realtime"
export const REALTIME_ACK_PATH = `${REALTIME_PREFIX}/ack`

/**
 * Every feature's routes, mounted under `APPLICATION_API_PREFIX`. The order is the contract's
 * path order.
 *
 * Every operation here declares `requireMember`, which admits only an active User, except
 * `removePushSubscription`, which a User no longer active may still call when signing out,
 * and those that declare `requireService`, which admits another application's service token.
 * Realtime, mounted beside these, resolves the request itself, so it can answer 204 instead of 401.
 */
export const applicationRoutes = createRouter()
  .route("/", currentActorRouter)
  .route("/", accountRouter)
  .route("/", oauthConsentRouter)
  .route("/", oidcClientAdministrationRouter)
  .route("/", avatarRouter)
  .route("/", membersRouter)
  .route("/", messagingRouter)
  .route("/", contentPhotosRouter)
  .route("/", postsRouter)
  .route("/", referencesRouter)
  .route("/", eventsRouter)
  .route("/", orgStructureRouter)
  .route("/", memberHistoryRouter)
  .route("/", usersRouter)
  .route("/", changeLogRouter)
  .route("/", broadcastsRouter)
  .route("/", applicationsRouter)

/**
 * Mounts realtime and the application routes on `router`. `createApi` serves what this mounts and
 * `getApiContract` documents it, so a route mounted here is always in the contract, in this order.
 */
export function mountRoutes<Router extends Hono<ApiEnv, Schema, string>>(
  router: Router,
  realtime: Omit<RealtimeRouterOptions, "policy">
) {
  router
    .route(REALTIME_PREFIX, createRealtimeRouter({ policy: activityPolicy, ...realtime }))
    .route(APPLICATION_API_PREFIX, applicationRoutes)
  return router
}
