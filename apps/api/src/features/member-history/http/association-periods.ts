import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, createRouter, jsonBody, requireMember } from "@/core/http"
import { correctAssociationPeriod, deleteAssociationPeriod, recordAssociationPeriod } from "@/features/org-structure"
import {
  day,
  dayAfter,
  organisationManager,
  organisationViolations,
  runCommand,
  userId
} from "@/features/org-structure/http"
import { AssociationStatusSchema } from "./schemas"

const periodParams = z.object({ periodId: z.uuid() })

const AssociationPeriodRecordSchema = z
  .object({
    status: AssociationStatusSchema,
    startDate: day(),
    lastDay: day().openapi({ description: "Inclusive, and before today." })
  })
  .openapi("AssociationPeriodRecord")

const AssociationPeriodCorrectionSchema = z
  .object({
    status: AssociationStatusSchema,
    startDate: day(),
    lastDay: day().optional().openapi({ description: "Inclusive, and before today. Left out for the status today." })
  })
  .openapi("AssociationPeriodCorrection")

const recordAssociationPeriodRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/members/{userId}/association-periods",
  operationId: "recordAssociationPeriod",
  summary: "Records an earlier period with a membership status in CSK.",
  description: "The status today takes `changeAssociationStatus`.",
  tags: ["org-structure"],
  request: { params: z.object({ userId }), ...jsonBody(AssociationPeriodRecordSchema) },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const correctAssociationPeriodRoute = createRoute({
  method: "put",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/association-periods/{periodId}",
  operationId: "correctAssociationPeriod",
  summary: "Corrects a mistaken period with a membership status.",
  description: "Of the status today only the first day can be corrected; the rest takes `changeAssociationStatus`.",
  tags: ["org-structure"],
  request: { params: periodParams, ...jsonBody(AssociationPeriodCorrectionSchema) },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

const deleteAssociationPeriodRoute = createRoute({
  method: "delete",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/association-periods/{periodId}",
  operationId: "deleteAssociationPeriod",
  summary: "Deletes a mistaken earlier period, as if it never existed.",
  description: "Refused for the status today.",
  tags: ["org-structure"],
  request: { params: periodParams },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

/** When someone was an Active, Passive or Former member, as their history tells it. */
export const associationPeriodsRouter = createRouter()
  .openapi(recordAssociationPeriodRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, "recordAssociationPeriod", (database) =>
      recordAssociationPeriod(database, { ...input, userId, endDate: dayAfter(lastDay) })
    )
  })
  .openapi(correctAssociationPeriodRoute, async (c) => {
    const { periodId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, "correctAssociationPeriod", (database) =>
      correctAssociationPeriod(database, { ...input, periodId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
  .openapi(deleteAssociationPeriodRoute, async (c) =>
    runCommand(c, "deleteAssociationPeriod", (database) => deleteAssociationPeriod(database, c.req.valid("param")))
  )
