import { $ } from "@hono/zod-openapi"
import { createRouter, type MemberEnv, requireMember } from "@/core/http"
import { organisationManager } from "@/features/org-structure/http"
import { historyPlanRouter } from "./history-plan"
import { memberRecordsRouter } from "./member-records"
import { recordsRouter } from "./records"

/** Correcting members' history, for those who may manage the organisation. Mounted under `/api/v1`. */
export const memberHistoryRouter = $(
  createRouter<MemberEnv>().use("/organisation/*", requireMember, organisationManager)
)
  .route("/", recordsRouter)
  .route("/", memberRecordsRouter)
  .route("/", historyPlanRouter)
