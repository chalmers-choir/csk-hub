import { audienceMembershipSchema } from "@csk-hub/shared/shared/visibility"
import { createRoute, z } from "@hono/zod-openapi"
import {
  CursorQuerySchema,
  createRouter,
  cursorPage,
  errorResponses,
  instant,
  jsonResponse,
  notFound,
  requireMember,
  validationFailure
} from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { decodeNewsFeedCursor, listLatestPosts, listNewsFeed, NEWS_FEED_PAGE_SIZE } from "../news-feed"
import { getPublishedPost, type NewsFeedEntry } from "../published"
import { postAccess } from "./context"
import {
  PostPermissionsSchema,
  PostLocaleSchema,
  postIdParams,
  RichTextDocumentSchema,
  PastGroupTypeSchema,
  VoiceCapabilitySchema
} from "./schemas"

const PublishedPostFields = {
  commentCount: z.int(),
  reactionCount: z.int(),
  id: z.string(),
  title: z.string(),
  locale: PostLocaleSchema,
  originalLocale: PostLocaleSchema,
  authorName: z
    .string()
    .nullable()
    .openapi({ description: "Null when the reader may not see who wrote a Group Post, or after Erasure." }),
  authorImage: z
    .string()
    .nullable()
    .openapi({ description: "A managed avatar URL for a personal Post by an active member; null for Group Posts." }),
  authorIsFormer: z.boolean().openapi({ description: "Whether the author, when shown, has since left CSK." }),
  showAuthor: z.boolean(),
  publisher: NullableGroupLabelSchema.openapi({ description: "The publishing Group; null for a personal Post." }),
  audienceMembership: audienceMembershipSchema,
  audienceAll: z.boolean().openapi({ description: "For everyone in CSK, and so without targets." }),
  lastEditorName: z.string().nullable(),
  lastEditorRecorded: z.boolean().openapi({ description: "Whether the byline names the last editor." }),
  publishedAt: instant(),
  pinnedAt: instant().nullable().openapi({ description: "When the published Post was pinned, or null." }),
  editedAt: instant().nullable().openapi({ description: "When the content or audience last changed after publishing." })
}

const ReaderTargetSchema = z
  .object({
    group: NullableGroupLabelSchema,
    voiceCapability: VoiceCapabilitySchema.nullable(),
    pastGroupType: PastGroupTypeSchema.nullable(),
    includesSitting: z.boolean()
  })
  .openapi("PostReaderTarget", {
    description:
      "An audience target visible to the reader. Without a group it names a Voice capability, or every past committee of a type."
  })

const NewsFeedEntrySchema = z
  .object({
    ...PublishedPostFields,
    targets: z.array(ReaderTargetSchema).openapi({
      description: "All targets for Post managers; else the reader's matching targets."
    }),
    body: RichTextDocumentSchema
  })
  .openapi("NewsFeedEntry")

const NewsFeedSchema = cursorPage("NewsFeedPage", NewsFeedEntrySchema.extend({ unread: z.boolean() }))
  .extend({
    pinnedItems: z.array(NewsFeedEntrySchema.extend({ unread: z.boolean() })).openapi({
      description:
        "The matching pinned Posts that are for the reader, on the first personal page only; also retained in ordinary pages for cursor stability."
    }),
    permissions: z.object({ create: z.boolean() })
  })
  .openapi("NewsFeed")

const PostViewSchema = NewsFeedEntrySchema.extend({
  permissions: PostPermissionsSchema.extend({ pin: z.boolean() }),
  revision: z
    .int()
    .nullable()
    .openapi({ description: "Pass to edit or recall commands; null when the reader may do neither." })
}).openapi("PostView")

const LatestPostsSchema = z
  .object({ items: z.array(z.object(PublishedPostFields)) })
  .openapi("LatestPosts", { description: "Newest first, without bodies or audience targets." })

function iso(date: Date) {
  return date.toISOString()
}

/** Picks the contract's fields, so internal columns never reach a client. */
function publishedFields(entry: Omit<NewsFeedEntry, "body" | "targets">) {
  return {
    id: entry.id,
    commentCount: entry.commentCount,
    reactionCount: entry.reactionCount,
    title: entry.title,
    locale: entry.locale,
    originalLocale: entry.originalLocale,
    authorName: entry.authorName,
    authorImage: entry.authorImage,
    authorIsFormer: entry.authorIsFormer,
    showAuthor: entry.showAuthor,
    publisher: entry.publisher,
    audienceMembership: entry.audienceMembership,
    audienceAll: entry.audienceAll,
    lastEditorName: entry.lastEditorName,
    lastEditorRecorded: entry.lastEditorRecorded,
    publishedAt: iso(entry.publishedAt),
    pinnedAt: entry.pinnedAt ? iso(entry.pinnedAt) : null,
    editedAt: entry.editedAt ? iso(entry.editedAt) : null
  }
}

function feedEntry(entry: NewsFeedEntry) {
  return { ...publishedFields(entry), targets: entry.targets, body: entry.body }
}

const listNewsFeedRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts",
  operationId: "listNewsFeed",
  summary: "A page of the News feed, unread first for personal scope and newest first within each group.",
  description: "With `query`, only Posts whose title or body match it, in web-search syntax.",
  tags: ["posts"],
  request: {
    query: CursorQuerySchema.extend({
      limit: z.coerce.number().int().min(1).max(100).default(NEWS_FEED_PAGE_SIZE),
      query: z.string().trim().max(200).optional(),
      scope: z.enum(["personal", "all"]).default("personal"),
      locale: PostLocaleSchema.default("sv")
    })
  },
  responses: {
    200: jsonResponse("The page.", NewsFeedSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const listLatestPostsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/latest",
  operationId: "listLatestPosts",
  summary: "The newest published Posts without their bodies, optionally unread only.",
  tags: ["posts"],
  request: {
    query: z.object({
      limit: z.coerce.number().int().min(1).max(20).default(3),
      unread: z.enum(["true", "false"]).optional(),
      locale: PostLocaleSchema.default("sv")
    })
  },
  responses: {
    200: jsonResponse("The newest Posts.", LatestPostsSchema),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

const getPostRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/{postId}",
  operationId: "getPost",
  summary: "A published Post with the caller's permissions on it.",
  description: "Drafts, Recalled Posts, discarded Posts and Posts outside the caller's audience are 404.",
  tags: ["posts"],
  request: { params: postIdParams, query: z.object({ locale: PostLocaleSchema.default("sv") }) },
  responses: {
    200: jsonResponse("The Post.", PostViewSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

/** The news feed and a published Post. Its GET `/posts/{postId}` comes last, after the fixed paths. */
export const postFeedRouter = createRouter()
  .openapi(listNewsFeedRoute, async (c) => {
    const { authorization, actor } = c.var
    const { cursor, limit, query, scope, locale } = c.req.valid("query")
    const after = cursor ? decodeNewsFeedCursor(cursor) : null
    if (cursor && !after) return validationFailure(c, [{ path: ["cursor"], code: "invalid_value" }])
    const page = await listNewsFeed(postAccess(c.var.services.database, actor), {
      query: query || undefined,
      after,
      limit,
      scope,
      locale
    })
    return c.json(
      {
        items: page.entries.map((entry) => ({ ...feedEntry(entry), unread: entry.unread })),
        pinnedItems: page.pinnedItems.map((entry) => ({ ...feedEntry(entry), unread: entry.unread })),
        nextCursor: page.nextCursor,
        permissions: { create: authorization.can({ action: "post.create" }) }
      },
      200
    )
  })
  .openapi(listLatestPostsRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const { limit, unread, locale } = c.req.valid("query")
    const posts = await listLatestPosts(access, limit, unread === "true", locale)
    return c.json({ items: posts.map(publishedFields) }, 200)
  })
  .openapi(getPostRoute, async (c) => {
    const access = postAccess(c.var.services.database, c.var.actor)
    const post = await getPublishedPost(access, c.req.valid("param").postId, c.req.valid("query").locale)
    if (!post) return notFound(c)
    return c.json(
      {
        ...feedEntry(post),
        permissions: {
          edit: post.permissions.update,
          publish: false,
          recall: post.permissions.unpublish,
          discard: false,
          pin: post.permissions.pin
        },
        revision: post.manageRevision
      },
      200
    )
  })
