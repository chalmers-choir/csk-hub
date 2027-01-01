import { GroupType } from "@csk-hub/shared/core/org-structure"
import { VOICES } from "@csk-hub/shared/shared/enum-values"
import { z } from "@hono/zod-openapi"

const groupLabelFields = {
  type: z.enum(GroupType),
  name: z.string().nullable(),
  organisationYear: z.number().int().nullable(),
  choirName: z.string().nullable(),
  sectionVoice: z.enum(VOICES).nullable(),
  archivedOn: z.iso.date().nullable().optional()
}

/** The contract's shape of `GroupLabelParts`, shared by every response that names a Group. */
export const GroupLabelSchema = z.object(groupLabelFields).openapi("GroupLabel", {
  description:
    "What a client needs to name a Group in its own locale: annual Groups are named by type and year, Sections by Choir and Section Voice. `archivedOn` is set on an archived Group."
})

/**
 * A `GroupLabel` or null, spelled out inline. `GroupLabelSchema.nullable()` would not do: OpenAPI
 * 3.0 cannot mark a `$ref` nullable, so the `nullable` lands in an `allOf` or `anyOf` beside it,
 * which the generated client reads as never null or as `unknown`.
 */
export const NullableGroupLabelSchema = z.object(groupLabelFields).nullable()
