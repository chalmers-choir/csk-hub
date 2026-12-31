import type { AuthorizationActor } from "./model"

/** Open to everyone who is signed in: the evaluator denies a missing or deactivated actor before any policy runs. */
export function anyActiveUser(): boolean {
  return true
}

export function isAdmin(actor: AuthorizationActor): boolean {
  return actor.isAdmin
}
