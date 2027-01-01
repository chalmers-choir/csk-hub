import { audienceMembershipSchema, visibilitySchema } from "../../../shared/visibility"
import { z } from "zod"
import { PAST_GROUP_TYPES } from "../../../core/org-structure"
import { validationMessageIds } from "../../../shared/schemas"
import { VOICE_DIVISIONS } from "../../voice/model"
import { postDocument } from "../post-document"
import { postTargetKey } from "./target-key"

export const POST_TITLE_MAX_LENGTH = 200

const postBodySchema = z.string().transform((value, ctx) => {
  const document = postDocument.parse(value)
  if (!document) {
    ctx.addIssue({ code: "custom", message: "The body is empty or is not a Post document." })
    return z.NEVER
  }
  return document
})

/** Form/storage values retain incomplete rows so a rejected save does not lose other targets. */
export const postTargetValuesSchema = z
  .array(
    z.object({
      groupId: z.uuid().nullable(),
      voiceCapability: z.enum(VOICE_DIVISIONS).nullish(),
      pastGroupType: z.enum(PAST_GROUP_TYPES).nullish(),
      includesSitting: z.boolean().optional()
    })
  )
  .max(100)

/** A Target to save names exactly one thing; duplicates are dropped. */
export const postTargetsSchema = postTargetValuesSchema
  .superRefine((targets, ctx) => {
    targets.forEach((target, index) => {
      const named = [target.groupId, target.voiceCapability, target.pastGroupType].filter(Boolean).length
      if (named > 1 || (target.includesSitting && !target.pastGroupType))
        ctx.addIssue({ code: "custom", path: [index] })
      if (named === 0)
        ctx.addIssue({ code: "custom", path: [index], message: validationMessageIds.audienceTargetIncomplete })
    })
  })
  .transform((targets) => [...new Map(targets.map((target) => [postTargetKey(target), target])).values()])

/** Parse the hidden target payload without accepting malformed targets as an empty audience. */
export function parsePostTargets(value: string) {
  try {
    const parsed = postTargetValuesSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export const postRevisionSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative())

export const postFormSchema = z.object({
  title: z.string().trim().min(1).max(POST_TITLE_MAX_LENGTH),
  body: postBodySchema,
  publisherGroupId: z
    .union([z.uuid(), z.literal("")])
    .default("")
    .transform((id) => id || null),
  audienceMembership: audienceMembershipSchema,
  visibility: visibilitySchema,
  audienceAll: z.boolean().default(false),
  targets: postTargetsSchema.default([]),
  revision: postRevisionSchema.optional()
})

export type PostFormInput = z.infer<typeof postFormSchema>
