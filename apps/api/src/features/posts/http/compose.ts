import {
  POST_TITLE_MAX_LENGTH,
  postTargetsSchema,
  postTargetValuesSchema
} from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { voiceCapabilityTargetWritesEnabled } from "@/core/config/env"
import {
  createRouter,
  domainError,
  domainErrorResponse,
  errorResponses,
  forbidden,
  instant,
  internalError,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationFailure,
  zodIssues
} from "@/core/http"
import { GroupLabelSchema } from "@/features/org-structure"
import {
  createPostCommand,
  discardDraftCommand,
  editPublishedPostCommand,
  type PostWriteResult,
  saveDraftCommand,
  unpublishPostCommand
} from "../compose/commands"
import type { PostContent } from "../lifecycle"
import { getEditablePost, getPostComposeOptions, listOwnDrafts } from "../service"
import { postAccess } from "./context"
import {
  PostPermissionsSchema,
  postIdParams,
  RichTextDocumentSchema,
  VoiceCapabilitySchema,
  VoiceFamilySchema
} from "./schemas"

const AudienceTargetSchema = z
  .object({
    groupId: z.string().nullable(),
    voiceFamily: VoiceFamilySchema.nullable(),
    voiceCapability: VoiceCapabilitySchema.nullable()
  })
  .openapi("PostAudienceTarget", {
    description: "The Group and any Voice criterion must both match. Targets combine with OR."
  })

const OwnDraftsSchema = z
  .object({
    items: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        savedAt: instant(),
        recalled: z.boolean().openapi({ description: "A Recalled Group Post shared with the Group's representatives." })
      })
    )
  })
  .openapi("OwnDrafts")

const ComposeOptionsSchema = z
  .object({
    groups: z
      .array(z.object({ id: z.string(), active: z.boolean(), label: GroupLabelSchema }))
      .openapi({ description: "Every Group the options mention, unsorted: clients sort by their own label." }),
    voiceCapabilityTargetsEnabled: z.boolean(),
    publisherIds: z.array(z.string()).openapi({ description: "Groups the caller may publish as." }),
    audiencesByPublisher: z.record(z.string(), z.array(z.string())).openapi({
      description: 'For each publisher id (`""` for personal), the Groups the caller may address.'
    })
  })
  .openapi("PostComposeOptions", { description: "Presentation only; every write validates its address again." })

const EditablePostSchema = z
  .object({
    post: z.object({
      id: z.string(),
      title: z.string(),
      body: RichTextDocumentSchema,
      state: z.enum(["draft", "published"]),
      savedAt: instant(),
      publisherGroupId: z.string().nullable(),
      audienceAll: z.boolean(),
      targets: z.array(AudienceTargetSchema),
      revision: z.int(),
      identityFixed: z.boolean().openapi({ description: "Once published, a Post's publisher never changes." }),
      recalled: z.boolean(),
      permissions: PostPermissionsSchema
    }),
    options: ComposeOptionsSchema
  })
  .openapi("EditablePost")

const PostAddressFields = {
  publisherGroupId: z.uuid().nullable(),
  audienceAll: z.boolean(),
  targets: postTargetValuesSchema.openapi({
    description:
      "A Target can name a Group, an assigned Voice family or a declared Voice division. Either Voice criterion may be scoped to a Group."
  })
}

const PostContentSchema = z.object({
  title: z.string().trim().min(1).max(POST_TITLE_MAX_LENGTH),
  body: RichTextDocumentSchema,
  voiceCapabilityTargetsSupported: z.literal(true).optional(),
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
  const issues = [
    ...(body ? [] : [{ path: ["body"], code: "invalid_value" }]),
    ...(targets.success ? [] : zodIssues(targets.error, ["targets"]))
  ]
  if (!body || !targets.success) return { failure: validationFailure(c, issues) }
  if (targets.data.some(({ voiceCapability }) => voiceCapability) && !voiceCapabilityTargetWritesEnabled())
    return { failure: forbidden(c) }
  if (audienceRequired && !input.audienceAll && targets.data.length === 0)
    return { failure: validationFailure(c, [{ path: ["targets"], code: validationMessageIds.audienceRequired }]) }
  const content: PostContent = {
    title: input.title,
    body,
    publisherGroupId: input.publisherGroupId,
    audienceAll: input.audienceAll,
    targets: targets.data,
    voiceCapabilityTargetsSupported: input.voiceCapabilityTargetsSupported === true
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

const listOwnDraftsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/drafts",
  operationId: "listOwnDrafts",
  summary: "The caller's private Drafts and the Recalled Group Posts they manage, most recently saved first.",
  tags: ["posts"],
  responses: { 200: jsonResponse("The unpublished Posts.", OwnDraftsSchema), 401: errorResponses[401] }
})

const getPostComposeOptionsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/compose-options",
  operationId: "getPostComposeOptions",
  summary: "The publishers and audiences the caller may choose for a new Post.",
  tags: ["posts"],
  responses: { 200: jsonResponse("The options.", ComposeOptionsSchema), 401: errorResponses[401] }
})

const getEditablePostRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/{postId}/edit",
  operationId: "getEditablePost",
  summary: "A Post as the caller may edit it, with the publishers and audiences they may choose.",
  description:
    "The caller's own Draft, a Recalled Group Post they manage, or a published Post they may change. Anything else is 404, including another author's Draft to an Admin.",
  tags: ["posts"],
  request: { params: postIdParams },
  responses: {
    200: jsonResponse("The Post.", EditablePostSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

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

/** Writing Posts: the caller's Drafts, the compose options and every write. */
export const postComposeRouter = createRouter()
  .openapi(listOwnDraftsRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const drafts = await listOwnDrafts(access)
    return c.json({ items: drafts.map((draft) => ({ ...draft, savedAt: draft.savedAt.toISOString() })) }, 200)
  })
  .openapi(getPostComposeOptionsRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    return c.json(await getPostComposeOptions(access), 200)
  })
  .openapi(getEditablePostRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const post = await getEditablePost(access, c.req.valid("param").postId)
    if (!post) return notFound(c)
    const options = await getPostComposeOptions(access, {
      fixedPublisherId: post.identityFixed ? post.publisherGroupId : null
    })
    const { canRepublish, canDiscard, savedAt, ...rest } = post
    const published = post.state === "published"
    return c.json(
      {
        post: {
          ...rest,
          savedAt: savedAt.toISOString(),
          permissions: {
            edit: true,
            publish: !published && (!post.recalled || canRepublish),
            // Whoever may change a published Post may also recall it.
            recall: published,
            discard: canDiscard
          }
        },
        options
      },
      200
    )
  })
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
