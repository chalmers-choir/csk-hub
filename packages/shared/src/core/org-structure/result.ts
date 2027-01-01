/**
 * Why a groups command was refused. Every rule the module enforces, and every constraint the
 * database enforces on its behalf, surfaces as one of these rather than as a thrown error.
 */
export const ORG_STRUCTURE_VIOLATIONS = [
  "invalid-date",
  "annual-group-needs-year",
  "annual-group-lifecycle-derived",
  "organisation-year-too-far-ahead",
  "invalid-group-name",
  "group-name-derived",
  "group-has-participation",
  "direct-membership-forbidden",
  "membership-dependency",
  "group-not-found",
  "group-archived",
  "group-name-taken",
  "committee-already-active",
  "group-name-ambiguous",
  "choir-created-with-sections",
  "section-count",
  "voice-in-several-sections",
  "section-archived-with-choir",
  "already-member",
  "not-a-member",
  "not-a-choir-member",
  "section-requires-placement",
  "invalid-membership-voice",
  "voice-not-sung-in-choir",
  "voice-not-sung-by-member",
  "already-in-section",
  "not-a-singer",
  "dirigent-without-voice",
  "same-voice",
  "position-not-found",
  "position-not-allowed",
  "position-outside-its-years",
  "position-taken",
  "already-holding-position",
  "already-holding-elected-post",
  "not-holding-position",
  "period-conflict",
  "history-changed",
  "former-member",
  "association-status-changed",
  "association-period-not-found"
] as const

export type OrgStructureViolation = (typeof ORG_STRUCTURE_VIOLATIONS)[number]

export type OrgStructureResult<T> = { success: true; data: T } | { success: false; error: OrgStructureViolation }
