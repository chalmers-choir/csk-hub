import { VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import { createRoute, z } from "@hono/zod-openapi"
import {
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  unauthenticated,
  validationFailure
} from "@/core/http"
import { getOwnVoiceCapabilities, saveOwnVoiceCapabilities } from "../edit-profile/service"
import { memberFacts, memberPath, VoiceDivisionSchema } from "./context"

const ProfileEditorSchema = z
  .object({
    voices: z.array(VoiceDivisionSchema),
    placed: z.array(z.object({ voice: VoiceDivisionSchema, singsAs: z.string() })).openapi({
      description: "The voices the member is placed to sing, now or later, which always stay among their voices."
    })
  })
  .openapi("ProfileEditor")

const getProfileEditorRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/members/{memberId}/profile",
  operationId: "getProfileEditor",
  summary: "The editable profile details of a member whose profile the caller may edit: only their own.",
  tags: ["members"],
  request: { params: memberPath },
  responses: {
    200: jsonResponse("The editable details.", ProfileEditorSchema),
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})

const updateProfileRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/members/{memberId}/profile",
  operationId: "updateProfile",
  summary:
    "Replaces the voices a member can sing, keeping those they are placed to sing. Only the member themself may.",
  tags: ["members"],
  request: {
    params: memberPath,
    ...jsonBody(z.object({ voices: z.array(VoiceDivisionSchema).max(VOICE_DIVISIONS.length) }).openapi("ProfileUpdate"))
  },
  responses: {
    200: jsonResponse("The saved details.", ProfileEditorSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})

/** What a member changes on their own profile. */
export const editProfileRouter = createRouter()
  .openapi(getProfileEditorRoute, async (c) => {
    const { authorization, actor } = c.var
    const facts = await memberFacts(c.var.services.database, actor.userId, c.req.valid("param").memberId)
    if (!facts) return notFound(c)
    authorization.requirePermission({ action: "member.editProfile", context: facts.context })
    return c.json(await getOwnVoiceCapabilities(c.var.services.database, actor.userId), 200)
  })
  .openapi(updateProfileRoute, async (c) => {
    const { authorization, actor } = c.var
    const facts = await memberFacts(c.var.services.database, actor.userId, c.req.valid("param").memberId)
    if (!facts) return notFound(c)
    authorization.requirePermission({ action: "member.editProfile", context: facts.context })
    const result = await saveOwnVoiceCapabilities(
      {
        database: c.var.services.database,
        actor,
        authorize: async (request) => authorization.requirePermission(request)
      },
      c.req.valid("json").voices
    )
    if (result.status === "success") {
      c.var.services.scheduleDelivery()
      return c.json({ voices: result.voices, placed: result.placed }, 200)
    }
    if (result.status === "error" && result.error === "deactivated-user") return unauthenticated(c)
    return validationFailure(c, [{ path: ["voices"], code: "invalid_value" }])
  })
