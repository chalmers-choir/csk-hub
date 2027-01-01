import { ORG_STRUCTURE_VIOLATIONS } from "@csk-hub/shared/core/org-structure"
import { HISTORY_PLAN_MAX_ENTRIES, historyPlanEntrySchema } from "@csk-hub/shared/features/org-structure/history-plan"
import { createRoute, z } from "@hono/zod-openapi"
import {
  commandResponses,
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember
} from "@/core/http"
import { applyHistoryPlan, checkHistoryPlan } from "@/features/org-structure"
import { organisationManager, organisationViolations, runCommand, userId } from "@/features/org-structure/http"

const memberParams = z.object({ userId })
// A copy, as a shared schema that loaded before `@hono/zod-openapi` has no `openapi` method.
const planEntry = historyPlanEntrySchema.clone().openapi("HistoryPlanEntry")
const planEntries = z.array(planEntry).min(1).max(HISTORY_PLAN_MAX_ENTRIES)

const checkHistoryPlanRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/members/{userId}/history-plan/check",
  operationId: "checkHistoryPlan",
  summary: "Says what adding a plan's periods to a person's history would do. Saves nothing.",
  tags: ["org-structure"],
  request: { params: memberParams, ...jsonBody(z.object({ entries: planEntries }).openapi("HistoryPlanEntries")) },
  responses: {
    200: jsonResponse(
      "The outcome of each entry.",
      z
        .object({
          revision: z.string().openapi({ description: "The history it was checked against, for saving." }),
          results: z
            .array(
              z
                .object({
                  status: z.enum(["new", "present", "refused"]),
                  reason: z.enum(ORG_STRUCTURE_VIOLATIONS).nullable()
                })
                .openapi("HistoryPlanResult")
            )
            .openapi({ description: "In the order of the entries." })
        })
        .openapi("HistoryPlanCheck")
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
    500: errorResponses[500]
  }
})

const applyHistoryPlanRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/members/{userId}/history-plan",
  operationId: "applyHistoryPlan",
  summary: "Adds a checked plan's periods to a person's history: all of them, or none.",
  description: "Refused with HISTORY_CHANGED when the person's history is no longer the one that was checked.",
  tags: ["org-structure"],
  request: {
    params: memberParams,
    ...jsonBody(z.object({ revision: z.string().min(1).max(100), entries: planEntries }).openapi("HistoryPlanApproval"))
  },
  responses: { ...commandResponses("Added."), 409: organisationViolations }
})

/** Adding many records at once from a plan written outside the Hub: checked first, then approved. */
export const historyPlanRouter = createRouter()
  .openapi(checkHistoryPlanRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { entries } = c.req.valid("json")
    const check = await checkHistoryPlan(c.var.services.database, { userId, entries })
    return check ? c.json(check, 200) : notFound(c)
  })
  .openapi(applyHistoryPlanRoute, async (c) => {
    const { userId } = c.req.valid("param")
    return runCommand(c, "applyHistoryPlan", (database) =>
      applyHistoryPlan(database, { ...c.req.valid("json"), userId })
    )
  })
