import { $ } from "@hono/zod-openapi"
import { createRouter, type MemberEnv, requireMember } from "@/core/http"
import { gigGroupsRouter, groupsRouter } from "./group-routes"
import { organisationManager } from "./organisation"
import { gigPositionsRouter, organisationRouter } from "./routes"

// What a feature that offers organisation commands of its own needs to answer like the ones here.
export { dayAfter, organisationManager, organisationYear, runCommand, userId } from "./organisation"
export {
  day,
  GroupTypeSchema,
  organisationViolations,
  PositionCodeSchema,
  VoiceDivisionSchema,
  VoiceFamilySchema,
  VoiceSchema
} from "./schemas"

/** Explicitly guarded gig commands are the only exception to the default organisation manager guard. */
export const orgStructureRouter = $(createRouter<MemberEnv>().use("/organisation/*", requireMember))
  .route("/", gigGroupsRouter)
  .route("/", gigPositionsRouter)
  .use("/organisation/*", organisationManager)
  .route("/", organisationRouter)
  .route("/", groupsRouter)
