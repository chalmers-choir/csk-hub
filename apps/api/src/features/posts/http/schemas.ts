import { locales } from "@csk-hub/shared/core/i18n/locales"
import { POST_TITLE_MAX_LENGTH } from "@csk-hub/shared/features/posts/compose/schemas"
import { VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import { PAST_GROUP_TYPES } from "@csk-hub/shared/core/org-structure"
import { z } from "@hono/zod-openapi"

export const RichTextDocumentSchema = z.record(z.string(), z.unknown()).openapi("RichTextDocument", {
  description: "The editor's document (ProseMirror JSON), restricted to what a Post body may contain."
})

export const PostLocaleSchema = z.enum(locales)
export const PostVariantSchema = z
  .object({
    locale: PostLocaleSchema,
    title: z.string().trim().min(1).max(POST_TITLE_MAX_LENGTH),
    body: RichTextDocumentSchema
  })
  .openapi("PostVariant")

export const PastGroupTypeSchema = z.enum(PAST_GROUP_TYPES)
export const VoiceCapabilitySchema = z.enum(VOICE_DIVISIONS)

export const PostPermissionsSchema = z
  .object({
    edit: z.boolean(),
    publish: z.boolean().openapi({ description: "May publish this unpublished Post, or republish a recalled one." }),
    recall: z.boolean().openapi({ description: "May unpublish this published Post." }),
    discard: z.boolean().openapi({ description: "May discard this private Draft for good." })
  })
  .openapi("PostPermissions", { description: "UI hints; every command checks again." })

export const postIdParams = z.object({ postId: z.string() })
