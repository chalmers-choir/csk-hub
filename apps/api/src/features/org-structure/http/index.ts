import { $ } from "@hono/zod-openapi"
import { createRouter, type MemberEnv, requireMember } from "@/core/http"
import { adminPagesRouter } from "./admin-pages"
import { committeesRouter } from "./committees"
import { gigGroupsRouter } from "./gig-groups"
import { groupsRouter } from "./groups"
import { organisationManager } from "./organisation"
import { positionsRouter } from "./positions"
import { singersRouter } from "./singers"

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

/**
 * The organisation, mounted under `/api/v1`. The routes above the manager guard each admit a gig
 * coordinator too; everything below it is for those who may manage the whole organisation.
 */
export const orgStructureRouter = $(createRouter<MemberEnv>().use("/organisation/*", requireMember))
  .route("/", groupsRouter)
  .route("/", gigGroupsRouter)
  .route("/", positionsRouter)
  .use("/organisation/*", organisationManager)
  .route("/", adminPagesRouter)
  .route("/", singersRouter)
  .route("/", committeesRouter)
