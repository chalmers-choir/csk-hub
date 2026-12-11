/**
 * Why a User administration command refuses. The API answers each as a 409 code
 * (`LAST_ADMIN`), which the web app translates.
 */
export const USER_COMMAND_VIOLATIONS = [
  "not-deactivated",
  "already-deactivated",
  "already-activated",
  "two-factor-not-enabled",
  "cannot-change-self",
  "last-admin",
  "deactivate-first",
  "confirmation-mismatch",
  "member-keeps-access"
] as const

export type UserCommandViolation = (typeof USER_COMMAND_VIOLATIONS)[number]
