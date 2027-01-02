import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonResponse, requireMember } from "@/core/http"
import { DIRECTORY_PAGE_SIZE, listMemberDirectory } from "../service"

const DirectoryMemberSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    username: z.string().nullable(),
    image: z.string().nullable(),
    associationStatus: z.enum(ASSOCIATION_STATUS_VALUES).nullable(),
    choirs: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        singsAs: z.string().nullable().openapi({ description: "The Choir and the member's own Voice, such as KKB2." })
      })
    )
  })
  .openapi("DirectoryMember")

const MemberDirectorySchema = z
  .object({
    query: z.string().openapi({ description: "The trimmed search that was applied." }),
    sections: z.array(z.string()),
    page: z.number().int().openapi({ description: "The page served, clamped to the last page." }),
    totalPages: z.number().int(),
    total: z.number().int(),
    items: z.array(DirectoryMemberSchema)
  })
  .openapi("MemberDirectory")

const listMembersRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/members",
  operationId: "listMembers",
  summary: "Other active members, searched by name or username and current choir section.",
  description: `Numbered pages of ${DIRECTORY_PAGE_SIZE}, ordered by name, because the directory shows page numbers and a member count.`,
  tags: ["members"],
  request: {
    query: z.object({
      query: z.string().max(200).optional(),
      section: z
        .string()
        .min(3)
        .max(NAME_MAX_LENGTH + 2)
        .regex(/.+[SATB][12]$/)
        .optional(),
      page: z.coerce.number().int().optional().openapi({ type: "integer" })
    })
  },
  responses: {
    200: jsonResponse("One directory page.", MemberDirectorySchema),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

/** The member directory. */
export const directoryRouter = createRouter().openapi(listMembersRoute, async (c) => {
  const { members, ...page } = await listMemberDirectory(c.var.services.database, {
    viewerId: c.var.actor.userId,
    ...c.req.valid("query")
  })
  return c.json({ ...page, items: members }, 200)
})
