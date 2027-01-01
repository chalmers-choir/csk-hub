import { claimGroupIds } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import { RECORD_KINDS } from "@/core/change-log"
import {
  CursorQuerySchema,
  createRouter,
  cursorPage,
  errorResponses,
  instant,
  jsonResponse,
  requireMember
} from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { day, VoiceDivisionSchema, VoiceFamilySchema } from "@/features/org-structure/http"
import { listChanges } from "../read"

// Inline rather than named, so that each can be null in the generated client.
const person = z.object({ id: z.string(), name: z.string() }).nullable()
const state = z
  .object({
    group: NullableGroupLabelSchema.openapi({ description: "Under the name it had then." }),
    positionCode: z.enum(PositionCode).optional(),
    status: z.enum(ASSOCIATION_STATUS_VALUES).optional(),
    voice: VoiceDivisionSchema.nullable().optional(),
    voiceFamily: VoiceFamilySchema.nullable().optional(),
    startDate: day().optional(),
    endDate: day().nullable().optional().openapi({ description: "Exclusive." }),
    active: z.boolean().optional(),
    roles: z.array(z.enum(["user", "admin"])).optional(),
    twoFactorEnabled: z.boolean().optional(),
    name: z.string().nullable().optional(),
    clientType: z.enum(["login", "service"]).optional(),
    disabled: z.boolean().optional(),
    identifier: z.string().optional(),
    redirectUrls: z.array(z.string()).optional(),
    scopes: z.array(z.string()).optional(),
    claimGroups: z.array(z.enum(claimGroupIds)).optional(),
    clientCredentialsScopes: z.array(z.string()).optional()
  })
  .nullable()

const ChangeSchema = z
  .object({
    id: z.int(),
    at: instant(),
    kind: z.enum(RECORD_KINDS),
    command: z.string(),
    actor: person.openapi({ description: "Who made the change; null once they are erased." }),
    actingAs: person.openapi({ description: "The User an Admin was signed in as when they made it." }),
    member: person.openapi({ description: "Whom it is about; null for a Group, and for an erased account." }),
    before: state.openapi({ description: "Null when the record was added. Has only what its kind has." }),
    after: state.openapi({ description: "Null when the record was removed." })
  })
  .openapi("Change")

const listChangesRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/change-log",
  operationId: "listChanges",
  summary: "Who changed what in the organisation, newest first. Admins only.",
  tags: ["change-log"],
  request: {
    query: CursorQuerySchema.extend({
      // The ID of the previous page's last entry.
      cursor: z
        .string()
        .regex(/^[1-9]\d{0,14}$/)
        .optional()
        .openapi({ description: "The `nextCursor` of the previous page." }),
      userId: z.string().min(1).optional().openapi({ description: "Only changes about this User." })
    })
  },
  responses: {
    200: jsonResponse("The page.", cursorPage("ChangeLogPage", ChangeSchema)),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

/** The change log, mounted under `/api/v1`. It can only be read. */
export const changeLogRouter = createRouter().openapi(listChangesRoute, async (c) => {
  c.var.authorization.requirePermission({ action: "changeLog.read" })
  const { cursor, ...filter } = c.req.valid("query")
  const { items, nextCursor } = await listChanges(c.var.services.database, {
    ...filter,
    before: cursor ? Number(cursor) : undefined
  })
  return c.json(
    {
      items: items.map(({ at, ...change }) => ({ ...change, at: at.toISOString() })),
      nextCursor: nextCursor === null ? null : String(nextCursor)
    },
    200
  )
})
