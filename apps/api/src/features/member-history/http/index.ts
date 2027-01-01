import { $ } from "@hono/zod-openapi"
import { createRouter } from "@/core/http"
import { associationPeriodsRouter } from "./association-periods"
import { historyPlanRouter } from "./history-plan"
import { memberRecordsRouter } from "./member-records"
import { recordsRouter } from "./records"

/** Correcting members' history. Every route is for those who may manage the organisation. Mounted under `/api/v1`. */
export const memberHistoryRouter = $(createRouter())
  .route("/", recordsRouter)
  .route("/", memberRecordsRouter)
  .route("/", associationPeriodsRouter)
  .route("/", historyPlanRouter)
