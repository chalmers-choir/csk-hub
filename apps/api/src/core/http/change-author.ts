import type { Context } from "hono"
import type { ChangeAuthor } from "@/core/change-log"
import type { MemberEnv } from "./request-context"

/** Whom the change log names for what this request does: the Admin behind an impersonated session, not its User. */
export function changeAuthor<Env extends MemberEnv>({
  var: { actor, request, requestId }
}: Context<Env>): ChangeAuthor {
  const { impersonatedBy } = request
  return {
    actorId: impersonatedBy ?? actor.userId,
    actingAsId: impersonatedBy && actor.userId,
    requestId
  }
}
