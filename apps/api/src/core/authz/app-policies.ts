import { anyActiveUser } from "./actors"
import type { AuthorizationPolicies } from "./model"

export const appPolicies = {
  "app.access": anyActiveUser
} satisfies Pick<AuthorizationPolicies, `app.${string}` & keyof AuthorizationPolicies>
