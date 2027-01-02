import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import {
  POST_TITLE_MAX_LENGTH,
  postTargetsSchema,
  postTargetValuesSchema
} from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import {
  createRouter,
  domainError,
  domainErrorResponse,
  errorResponses,
  forbidden,
  internalError,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationFailure,
  zodIssues
} from "@/core/http"
import {
  createPostCommand,
  discardDraftCommand,
  editPublishedPostCommand,
  type PostWriteResult,
  saveDraftCommand,
  unpublishPostCommand
} from "../compose/commands"
import type { PostContent } from "../lifecycle"
import { postAccess } from "./context"
import { postIdParams, RichTextDocumentSchema, PostLocaleSchema, PostVariantSchema } from "./schemas"

const PostAddressFields = {
  publisherGroupId: z.uuid().nullable(),
  audienceMembership: audienceMembershipSchema,
  visibility: visibilitySchema.describe(
    "Additional readers outside the audience. Active and Former together require Passive."
  ),
  audienceAll: z.boolean().openapi({
    description: "For everyone in CSK. Refused together with targets."
  }),
  targets: postTargetValuesSchema.openapi({
    description:
      "Each target names one thing: a Group, a Voice capability or a type of past committee. All are of one kind, where every committee counts as the same kind."
  })
}

const PostContentSchema = z.object({
  title: z.string().trim().min(1).max(POST_TITLE_MAX_LENGTH),
  body: RichTextDocumentSchema,
  originalLocale: PostLocaleSchema,
  translations: z.array(PostVariantSchema).max(2),
  ...PostAddressFields
})

const revision = z.int().nonnegative().openapi({ description: "The revision the caller loaded." })

const SavedPostSchema = z.object({ id: z.string(), revision: z.int() }).openapi("SavedPost")

const conflictKinds = ["post-changed"] as const

const writeFailures = {
  400: errorResponses[400],
  401: errorResponses[401],
  403: errorResponses[403],
  404: errorResponses[404],
  409: {
    ...domainErrorResponse("PostConflict", conflictKinds),
    description: "`POST_CHANGED`: the Post changed since the caller loaded `revision`; nothing was saved."
  },
  500: { ...errorResponses[500], description: "`INTERNAL`: the write failed and nothing was saved." }
}

/**
 * The validated content of a write, or the 400 explaining why there is none. A publish, and an
 * edit of a published Post, must name an audience; a Draft may have none.
 */
function readContent(c: Context, input: z.infer<typeof PostContentSchema>, audienceRequired: boolean) {
  const body = postDocument.parse(JSON.stringify(input.body))
  const targets = postTargetsSchema.safeParse(input.targets)
  const seen = new Set([input.originalLocale])
  const translations = input.translations.flatMap((variant) => {
    const parsed = postDocument.parse(JSON.stringify(variant.body))
    if (!parsed || seen.has(variant.locale)) return []
    seen.add(variant.locale)
    return [{ ...variant, body: parsed }]
  })
  const issues = [
    ...(body ? [] : [{ path: ["body"], code: "invalid_value" }]),
    ...(translations.length === input.translations.length ? [] : [{ path: ["translations"], code: "invalid_value" }]),
    ...(targets.success ? [] : zodIssues(targets.error, ["targets"]))
  ]
  if (!body || !targets.success || translations.length !== input.translations.length)
    return { failure: validationFailure(c, issues) }
  if (audienceRequired && !input.audienceAll && targets.data.length === 0)
    return { failure: validationFailure(c, [{ path: ["targets"], code: validationMessageIds.audienceRequired }]) }
  const content: PostContent = {
    title: input.title,
    body,
    originalLocale: input.originalLocale,
    translations,
    publisherGroupId: input.publisherGroupId,
    audienceMembership: input.audienceMembership,
    visibility: input.visibility,
    audienceAll: input.audienceAll,
    targets: targets.data
  }
  return { content }
}

/** The response for a write that did not succeed; a failed write, and anything unforeseen, is 500. */
function writeFailure(c: Context, result: PostWriteResult<object>) {
  if (result.status === "unauthorized") return forbidden(c)
  if (result.status === "unavailable") return notFound(c)
  if (result.status === "conflict") return domainError(c, "post-changed")
  return internalError(c)
}

const createPostRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/posts",
  operationId: "createPost",
  summary: "Writes a new Post, published at once or kept as the caller's Draft.",
  description: "A publish must name an audience: `audienceAll`, or at least one target.",
  tags: ["posts"],
  request: jsonBody(PostContentSchema.extend({ publish: z.boolean() })),
  responses: { 201: jsonResponse("The new Post.", SavedPostSchema), ...writeFailures }
})

const saveDraftRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/posts/{postId}/draft",
  operationId: "saveDraft",
  summary: "Saves an unpublished Post the caller may edit, and publishes it when `publish` is true.",
  tags: ["posts"],
  request: { params: postIdParams, ...jsonBody(PostContentSchema.extend({ publish: z.boolean(), revision })) },
  responses: { 200: jsonResponse("The saved Post.", SavedPostSchema), ...writeFailures }
})

const editPublishedPostRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/posts/{postId}/published",
  operationId: "editPublishedPost",
  summary: "Changes a published Post in place; readers see the change at once.",
  tags: ["posts"],
  request: { params: postIdParams, ...jsonBody(PostContentSchema.extend({ revision })) },
  responses: { 200: jsonResponse("The saved Post.", SavedPostSchema), ...writeFailures }
})

const unpublishPostRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/posts/{postId}/recall",
  operationId: "unpublishPost",
  summary: "Unpublishes a Post: a personal Post goes back to its author's Drafts, a Group Post to its Group.",
  tags: ["posts"],
  request: { params: postIdParams, ...jsonBody(z.object({ revision })) },
  responses: {
    200: jsonResponse(
      "Whose unpublished Posts received it.",
      z
        .object({ id: z.string(), revision: z.int(), unpublishedTo: z.enum(["own", "author", "group"]) })
        .openapi("RecalledPost")
    ),
    ...writeFailures
  }
})

const discardDraftRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/posts/{postId}/discard",
  operationId: "discardDraft",
  summary: "Throws the caller's private Draft away for good. It is hidden, never deleted.",
  tags: ["posts"],
  request: { params: postIdParams, ...jsonBody(z.object({ revision })) },
  responses: { 204: { description: "Discarded." }, ...writeFailures }
})

/** Every write of a Post: saving, publishing, editing, unpublishing and discarding it. */
export const postCommandsRouter = createRouter()
  .openapi(createPostRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const input = c.req.valid("json")
    const { content, failure } = readContent(c, input, input.publish)
    if (failure) return failure
    const result = await createPostCommand(access, { content, publish: input.publish })
    if (result.status !== "success") return writeFailure(c, result)
    c.var.services.scheduleDelivery()
    return c.json({ id: result.postId, revision: result.revision }, 201)
  })
  .openapi(saveDraftRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const input = c.req.valid("json")
    const { content, failure } = readContent(c, input, input.publish)
    if (failure) return failure
    const result = await saveDraftCommand(access, {
      postId: c.req.valid("param").postId,
      content,
      publish: input.publish,
      revision: input.revision
    })
    if (result.status !== "success") return writeFailure(c, result)
    c.var.services.scheduleDelivery()
    return c.json({ id: result.postId, revision: result.revision }, 200)
  })
  .openapi(editPublishedPostRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const input = c.req.valid("json")
    const { content, failure } = readContent(c, input, true)
    if (failure) return failure
    const result = await editPublishedPostCommand(access, {
      postId: c.req.valid("param").postId,
      content,
      revision: input.revision
    })
    if (result.status !== "success") return writeFailure(c, result)
    c.var.services.scheduleDelivery()
    return c.json({ id: result.postId, revision: result.revision }, 200)
  })
  .openapi(unpublishPostRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const result = await unpublishPostCommand(access, {
      postId: c.req.valid("param").postId,
      revision: c.req.valid("json").revision
    })
    if (result.status !== "success") return writeFailure(c, result)
    c.var.services.scheduleDelivery()
    return c.json({ id: result.postId, revision: result.revision, unpublishedTo: result.unpublishedTo }, 200)
  })
  .openapi(discardDraftRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const result = await discardDraftCommand(access, {
      postId: c.req.valid("param").postId,
      revision: c.req.valid("json").revision
    })
    if (result.status !== "success") return writeFailure(c, result)
    return c.body(null, 204)
  })
