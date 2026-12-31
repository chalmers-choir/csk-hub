import { $ } from "@hono/zod-openapi"
import { createRouter, type MemberEnv, requireMember } from "@/core/http"
import { gigGroupsRouter, groupsRouter } from "./group-routes"
import { historyRouter } from "./history-routes"
import { memberHistoryRouter } from "./member-history-routes"
import { organisationManager } from "./organisation"
import { gigPositionsRouter, organisationRouter } from "./routes"

/** Explicitly guarded gig commands are the only exception to the default organisation manager guard. */
export const orgStructureRouter = $(createRouter<MemberEnv>().use("/organisation/*", requireMember))
  .route("/", gigGroupsRouter)
  .route("/", gigPositionsRouter)
  .use("/organisation/*", organisationManager)
  .route("/", organisationRouter)
  .route("/", groupsRouter)
  .route("/", historyRouter)
  .route("/", memberHistoryRouter)
