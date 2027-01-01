import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import type { Database } from "@/core/db"
import { createRouter, errorResponses, jsonResponse, notFound, requireMember } from "@/core/http"
import { getMemberHistory, MemberHistorySchema } from "@/features/member-history"
import { findDirectConversation } from "@/features/messaging/reading"
import { type GroupLabelParts, GroupLabelSchema, listGroupLabelParts } from "@/features/org-structure"
import type { getMemberProfile } from "../service"
import { memberFacts, memberPath, VoiceDivisionSchema } from "./context"

const LabelledGroupSchema = z.object({ groupId: z.string(), label: GroupLabelSchema })

const MemberGroupFields = LabelledGroupSchema.extend({
  active: z.boolean(),
  startDate: z.string().openapi({ format: "date" }),
  voice: VoiceDivisionSchema.nullable().openapi({ description: "The singer's assigned Voice in this Section." }),
  positions: z.array(z.object({ id: z.string(), positionCode: z.enum(PositionCode).nullable(), name: z.string() }))
})

const MemberGroupSchema = MemberGroupFields.openapi("MemberGroup")

const MemberProfileSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    username: z.string().nullable(),
    image: z.string().nullable(),
    associationStatus: z.enum(ASSOCIATION_STATUS_VALUES).nullable(),
    email: z.string().nullable().openapi({ description: "Present only when the caller may read it." }),
    isOwn: z.boolean(),
    capabilities: z.array(VoiceDivisionSchema).openapi({
      description: "The voices the member can sing: those they report, and those they are placed to sing."
    }),
    choirs: z.array(MemberGroupFields.extend({ section: MemberGroupFields.nullable() })),
    groups: z.array(MemberGroupSchema).openapi({ description: "Current Groups outside any Choir." }),
    positions: z.array(
      z.object({
        id: z.string().openapi({ description: "The appointment's ID." }),
        positionCode: z.enum(PositionCode).nullable(),
        name: z.string(),
        context: LabelledGroupSchema,
        groups: z
          .array(LabelledGroupSchema)
          .openapi({ description: "The member's current Groups the appointment spans." })
      })
    )
  })
  .openapi("MemberProfile")

const MemberProfileViewSchema = z
  .object({
    profile: MemberProfileSchema,
    permissions: z
      .object({
        canEdit: z.boolean(),
        canReadEmail: z.boolean(),
        canMessage: z.boolean().openapi({ description: "Whether the caller may message this member." })
      })
      .openapi({ description: "UI hints for the current User; every operation re-checks authority." }),
    messageConversationId: z
      .string()
      .nullable()
      .openapi({ description: "The existing Direct Conversation with this member, if any." })
  })
  .openapi("MemberProfileView")

const getMemberProfileRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/members/{memberId}",
  operationId: "getMemberProfile",
  summary: "An active member's profile with the caller's permissions on it.",
  tags: ["members"],
  request: { params: memberPath },
  responses: {
    200: jsonResponse("The profile.", MemberProfileViewSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const getMemberHistoryRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/members/{memberId}/history",
  operationId: "getMemberHistory",
  summary: "Everything an active member has been part of: Choir placements, Positions and Group Memberships.",
  tags: ["members"],
  request: { params: memberPath },
  responses: {
    200: jsonResponse("The history.", MemberHistorySchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

type Profile = NonNullable<Awaited<ReturnType<typeof getMemberProfile>>>

async function presentProfile(database: Database, profile: Profile) {
  const { banned: _, choirs, groups, positions, ...person } = profile
  const labels = await listGroupLabelParts(database, [
    ...choirs.flatMap(({ groupId, section }) => (section ? [groupId, section.groupId] : [groupId])),
    ...groups.map(({ groupId }) => groupId),
    ...positions.flatMap(({ contextGroupId, groupIds }) => [contextGroupId, ...groupIds])
  ])
  const labelled = (groupId: string) => ({ groupId, label: labels.get(groupId) as GroupLabelParts })
  const group = ({ groupId, startDate, voice, positions }: Profile["groups"][number]) => ({
    ...labelled(groupId),
    active: true,
    startDate,
    voice,
    positions: positions.map(({ id, positionCode }) => ({ id, positionCode, name: positionCode }))
  })
  return {
    ...person,
    choirs: choirs.map((choir) => ({ ...group(choir), section: choir.section ? group(choir.section) : null })),
    groups: groups.map(group),
    positions: positions.map(({ id, positionCode, contextGroupId, groupIds }) => ({
      id,
      positionCode,
      name: positionCode,
      context: labelled(contextGroupId),
      groups: groupIds.map(labelled)
    }))
  }
}

/** A member as other members see them: their profile and their history. */
export const profileRouter = createRouter()
  .openapi(getMemberProfileRoute, async (c) => {
    const { authorization, actor } = c.var
    const { memberId } = c.req.valid("param")
    const facts = await memberFacts(c.var.services.database, actor.userId, memberId)
    if (!facts || !authorization.can({ action: "member.read", context: facts.context })) return notFound(c)
    const canReadEmail = authorization.can({ action: "member.readEmail", context: facts.context })
    const canMessage = memberId !== actor.userId
    const profile = await presentProfile(c.var.services.database, facts.profile)
    return c.json(
      {
        profile: { ...profile, email: canReadEmail ? facts.profile.email : null },
        permissions: {
          canEdit: authorization.can({ action: "member.editProfile", context: facts.context }),
          canReadEmail,
          canMessage
        },
        messageConversationId: canMessage
          ? await findDirectConversation(c.var.services.database, { userId: actor.userId, otherUserId: memberId })
          : null
      },
      200
    )
  })
  .openapi(getMemberHistoryRoute, async (c) => {
    const { authorization, actor } = c.var
    const { memberId } = c.req.valid("param")
    const facts = await memberFacts(c.var.services.database, actor.userId, memberId)
    if (!facts || !authorization.can({ action: "member.read", context: facts.context })) return notFound(c)
    const history = await getMemberHistory(c.var.services.database, memberId)
    return history ? c.json(history, 200) : notFound(c)
  })
