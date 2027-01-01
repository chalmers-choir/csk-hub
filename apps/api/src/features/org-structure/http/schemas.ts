import { GroupType, ORG_STRUCTURE_VIOLATIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure/limits"
import { VOICE_DIVISIONS, VOICE_FAMILIES, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { ASSOCIATION_STATUS_VALUES, VOICES } from "@csk-hub/shared/shared/enum-values"
import { z } from "@hono/zod-openapi"
import { domainErrorResponse } from "@/core/http"

/*
 * The contract's names for the organisation read models in `@csk-hub/shared/features/org-structure/model`.
 * Every Admin page response is built from these, so the web app reads each response as those types.
 */

export const GroupTypeSchema = z.enum(GroupType)
export const PositionCodeSchema = z.enum(PositionCode)
export const VoiceSchema = z.enum(VOICES)
export const VoiceDivisionSchema = z.enum(VOICE_DIVISIONS as [VoiceDivision, ...VoiceDivision[]])
export const VoiceFamilySchema = z.enum(VOICE_FAMILIES)

/** A calendar day, `YYYY-MM-DD`. */
export function day() {
  return z.iso.date().openapi({ format: "date" })
}

export const IdName = z.object({ id: z.string(), name: z.string() })

export const SingerPlacementSchema = z
  .object({
    membershipId: z.string(),
    choirId: z.string(),
    choirName: z.string(),
    divided: z.boolean().openapi({ description: "Whether the Section sings a division (MK, DK) or a family (KK)." }),
    sectionId: z.string(),
    singsAs: z.string().openapi({ description: "The Choir and their own Voice, such as KKB2." }),
    voice: VoiceDivisionSchema,
    choirSince: day().openapi({ description: "When they joined the Choir; a Voice change does not restart it." }),
    startDate: day(),
    endDate: day().nullable().openapi({ description: "The first day of a planned change away from it." })
  })
  .openapi("SingerPlacement")

export const PersonSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    associationStatus: z
      .enum(ASSOCIATION_STATUS_VALUES)
      .nullable()
      .openapi({ description: "Null without an Association membership, as for an account awaiting classification." }),
    choirs: z.array(z.object({ id: z.string(), name: z.string(), since: day() })),
    placements: z.array(SingerPlacementSchema),
    planned: z.array(SingerPlacementSchema),
    voices: z.array(VoiceDivisionSchema).openapi({ description: "Declared or sung in a Section." })
  })
  .openapi("OrganisationPerson", {
    description: "A User who is not deactivated, as the Admin pages' pickers and rosters show them. Sorted by name."
  })

export const ChoirStructureSchema = z
  .object({ id: z.string(), name: z.string(), sections: z.array(IdName.extend({ voice: VoiceSchema })) })
  .openapi("ChoirStructure", { description: "An active Choir and its Sections, highest Voice first." })

export const GroupNameSchema = z
  .object({ name: z.string().trim().min(1).max(NAME_MAX_LENGTH) })
  .openapi("GroupNameInput")

export const groupParams = z.object({ groupId: z.uuid() })

export const RosterMemberSchema = z
  .object({
    membershipId: z.string(),
    userId: z.string(),
    name: z.string(),
    voice: VoiceDivisionSchema.nullable(),
    voiceFamily: VoiceFamilySchema.nullable(),
    choirs: z.array(IdName),
    startDate: day(),
    endDate: day().nullable().openapi({ description: "Exclusive." })
  })
  .openapi("RosterMember")

const SlotHolderSchema = z
  .object({
    appointmentId: z.string(),
    userId: z.string(),
    name: z.string(),
    deactivated: z.boolean(),
    startDate: day(),
    endDate: day().nullable().openapi({ description: "Exclusive." })
  })
  .openapi("SlotHolder")

export const ErasedPeriodSchema = z
  .object({ id: z.string(), startDate: day(), endDate: day().openapi({ description: "Exclusive." }) })
  .openapi("ErasedPeriod", { description: "What remains of a tenure or Membership once its person is erased." })

export const PositionSlotSchema = z
  .object({
    key: z.string(),
    positionCode: PositionCodeSchema,
    contextType: GroupTypeSchema,
    contextGroupId: z
      .string()
      .nullable()
      .openapi({ description: "Null for an annual Group whose year is not set up yet." }),
    choir: IdName.nullable(),
    section: IdName.nullable(),
    organisationYear: z.int().nullable(),
    holders: z.array(SlotHolderSchema).openapi({ description: "Earliest first." }),
    erased: z.array(ErasedPeriodSchema).openapi({ description: "Earlier holders who have been erased." })
  })
  .openapi("PositionSlot", { description: "One Position in its context, vacant or held." })

export const HelperNoticesSchema = z
  .record(z.string(), z.array(z.object({ userId: z.string(), type: GroupTypeSchema })))
  .openapi("HelperNotices", {
    description: "By Position key: who would stop being a Helper, and where, by taking that Position."
  })

export const OrganisationPermissionsSchema = z
  .object({ manage: z.boolean().openapi({ description: "May change the organisation." }) })
  .openapi("OrganisationPermissions", { description: "UI hints; every operation checks again." })

/** The fields of a year-by-year page. */
export const yearContextFields = {
  today: day(),
  years: z.array(z.int()).openapi({ description: "The years to step through, oldest first." }),
  currentYear: z.int(),
  year: z.int().openapi({ description: "The year shown: the one asked for when it can be stepped to." }),
  setUp: z.boolean().openapi({ description: "Whether the year's annual Groups exist yet." }),
  people: z.array(PersonSchema)
}

export const organisationViolations = {
  ...domainErrorResponse("OrgStructureViolation", ORG_STRUCTURE_VIOLATIONS),
  description: "An organisation rule refused the change; nothing was saved."
}
