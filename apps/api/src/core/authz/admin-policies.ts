import { isAdmin } from "./actors"
import type { AuthorizationPolicies } from "./model"

/** Account-specific safeguards still apply in their workflows. */
export const adminPolicies = {
  "admin.access": isAdmin,
  "changeLog.read": isAdmin,
  "user.administer": isAdmin,
  "oidcClient.manage": isAdmin,
  "notification.broadcast": isAdmin
} satisfies Partial<AuthorizationPolicies>
