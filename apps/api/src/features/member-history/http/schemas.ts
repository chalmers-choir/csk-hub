import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { z } from "@hono/zod-openapi"
import { GroupLabelSchema } from "@/features/org-structure"
import {
  day,
  GroupTypeSchema,
  PositionCodeSchema,
  VoiceDivisionSchema,
  VoiceFamilySchema,
  VoiceSchema
} from "@/features/org-structure/http"

export const AssociationStatusSchema = z.enum(ASSOCIATION_STATUS_VALUES)

const label = GroupLabelSchema
const exclusiveEnd = day().nullable().openapi({ description: "Exclusive." })

/** A person's whole history; members read it through `GET /members/{memberId}/history`. */
export const MemberHistorySchema = z
  .object({
    person: z.object({ id: z.string(), name: z.string() }),
    joinedAt: day(),
    associationPeriods: z
      .array(
        z
          .object({
            id: z.string(),
            status: AssociationStatusSchema,
            startDate: day(),
            endDate: exclusiveEnd
          })
          .openapi("AssociationPeriod")
      )
      .openapi({ description: "Every membership status in CSK, newest first. The one without an end is today's." }),
    placements: z.array(
      z
        .object({
          membershipId: z.string(),
          choirId: z.string(),
          startDate: day(),
          endDate: exclusiveEnd,
          voices: z.array(
            z.object({ sectionId: z.string(), voice: VoiceDivisionSchema, startDate: day(), endDate: exclusiveEnd })
          )
        })
        .openapi("HistoryChoirPlacement")
    ),
    appointments: z.array(
      z
        .object({
          id: z.string(),
          positionCode: PositionCodeSchema,
          contextGroupId: z.string(),
          contextLabel: label,
          organisationYear: z.int().nullable(),
          startDate: day(),
          endDate: exclusiveEnd
        })
        .openapi("MemberTenure")
    ),
    memberships: z
      .array(
        z
          .object({
            id: z.string(),
            groupId: z.string(),
            label,
            type: GroupTypeSchema,
            organisationYear: z.int().nullable(),
            voice: VoiceDivisionSchema.nullable(),
            voiceFamily: VoiceFamilySchema.nullable(),
            startDate: day(),
            endDate: exclusiveEnd
          })
          .openapi("MemberGroupMembership")
      )
      .openapi({ description: "Memberships outside the Choirs and their Sections." }),
    choirs: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        active: z.boolean(),
        sections: z.array(z.object({ id: z.string(), voice: VoiceSchema, active: z.boolean() }))
      })
    ),
    groups: z
      .array(z.object({ id: z.string(), label, type: GroupTypeSchema, active: z.boolean() }))
      .openapi({ description: "The Groups without a year that take Members directly, archived ones included." })
  })
  .openapi("MemberHistory")
