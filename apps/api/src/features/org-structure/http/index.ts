import { $ } from "@hono/zod-openapi"
import { createRouter, type MemberEnv, requireMember } from "@/core/http"
import { groupsRouter } from "./group-routes"
import { groupHistoryRouter } from "./history-routes"
import { memberHistoryRouter } from "./member-history-routes"
import { organisationManager } from "./organisation"
import { organisationRouter } from "./routes"

/**
 * The organisation's Admin pages, mounted under `/api/v1`. Every `/organisation/*` operation is
 * for those who may manage the organisation; the guard is added here once for all of them.
 */
export const orgStructureRouter = $(
  createRouter<MemberEnv>().use("/organisation/*", requireMember, organisationManager)
)
  .route("/", organisationRouter)
  .route("/", groupsRouter)
  .route("/", groupHistoryRouter)
  .route("/", memberHistoryRouter)
