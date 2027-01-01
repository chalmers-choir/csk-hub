import { audienceMembershipSchema, visibilitySchema } from "../../../shared/visibility"
import { z } from "zod"
import { PAST_GROUP_TYPES } from "../../../core/org-structure"
import { validationMessageIds } from "../../../shared/schemas"
import { VOICE_DIVISIONS, VOICE_FAMILIES } from "../../voice/model"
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
      voiceFamily: z.enum(VOICE_FAMILIES).nullable(),
      voiceCapability: z.enum(VOICE_DIVISIONS).nullish(),
      pastGroupType: z.enum(PAST_GROUP_TYPES).nullish(),
      includesSitting: z.boolean().optional()
    })
  )
  .max(100)

/** Persisted Targets specify at least one criterion; duplicate Targets are normalized. */
export const postTargetsSchema = postTargetValuesSchema
  .superRefine((targets, ctx) => {
    targets.forEach((target, index) => {
      const isNarrowed = target.groupId !== null || target.voiceFamily !== null || Boolean(target.voiceCapability)
      if (target.voiceFamily && target.voiceCapability) ctx.addIssue({ code: "custom", path: [index] })
      if (target.pastGroupType ? isNarrowed : target.includesSitting) ctx.addIssue({ code: "custom", path: [index] })
      if (!isNarrowed && !target.pastGroupType)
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
  audienceMembership: audienceMembershipSchema.optional(),
  visibility: visibilitySchema.optional(),
  audienceAll: z.boolean().default(false),
  includeFormer: z.boolean().default(false),
  targets: postTargetsSchema.default([]),
  revision: postRevisionSchema.optional()
})

export type PostFormInput = z.infer<typeof postFormSchema>
