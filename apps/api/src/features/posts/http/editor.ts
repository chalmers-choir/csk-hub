import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, instant, jsonResponse, notFound, requireMember } from "@/core/http"
import { GroupLabelSchema } from "@/features/org-structure"
import { getEditablePost, getPostComposeOptions, listOwnDrafts } from "../compose/reads"
import { postAccess } from "./context"
import {
  PastGroupTypeSchema,
  postIdParams,
  PostPermissionsSchema,
  PostLocaleSchema,
  PostVariantSchema,
  RichTextDocumentSchema,
  VoiceCapabilitySchema
} from "./schemas"

const AudienceTargetSchema = z
  .object({
    groupId: z.string().nullable(),
    voiceCapability: VoiceCapabilitySchema.nullable(),
    pastGroupType: PastGroupTypeSchema.nullable(),
    includesSitting: z.boolean()
  })
  .openapi("PostAudienceTarget", {
    description:
      "Names a Group, a Voice capability or, with `pastGroupType`, every past committee of the type, and the sitting one with `includesSitting`. Any one target is enough."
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
    publisherIds: z.array(z.string()).openapi({ description: "Groups the caller may publish as." }),
    audiencesByPublisher: z.record(z.string(), z.array(z.string())).openapi({
      description: 'For each publisher id (`""` for personal), the Groups the caller may address.'
    }),
    pastGroupTypes: z
      .array(PastGroupTypeSchema)
      .openapi({ description: "The types whose past committees the caller may address all at once." })
  })
  .openapi("PostComposeOptions", { description: "Presentation only; every write validates its address again." })

const EditablePostSchema = z
  .object({
    post: z.object({
      id: z.string(),
      title: z.string(),
      body: RichTextDocumentSchema,
      originalLocale: PostLocaleSchema,
      translations: z.array(PostVariantSchema),
      state: z.enum(["draft", "published"]),
      savedAt: instant(),
      publisherGroupId: z.string().nullable(),
      audienceMembership: audienceMembershipSchema,
      visibility: visibilitySchema,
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

const listOwnDraftsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/drafts",
  operationId: "listOwnDrafts",
  summary: "The caller's private Drafts and the Recalled Group Posts they manage, most recently saved first.",
  tags: ["posts"],
  request: { query: z.object({ locale: PostLocaleSchema.default("sv") }) },
  responses: {
    200: jsonResponse("The unpublished Posts.", OwnDraftsSchema),
    400: errorResponses[400],
    401: errorResponses[401]
  }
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

/** What the Post editor opens with: the caller's Drafts, the compose options and a Post to edit. */
export const postEditorRouter = createRouter()
  .openapi(listOwnDraftsRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const drafts = await listOwnDrafts(access, c.req.valid("query").locale)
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
