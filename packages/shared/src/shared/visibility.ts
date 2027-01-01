import { z } from "zod"

export const VISIBILITY_CHOIRS = ["MK", "DK", "KK"] as const
export const MEMBERSHIP_STATUSES = ["active", "passive", "former"] as const

const membershipFields = z.object({ active: z.boolean(), passive: z.boolean(), former: z.boolean() })

export type MembershipSelection = z.infer<typeof membershipFields>

export const ACTIVE_ONLY: MembershipSelection = { active: true, passive: false, former: false }

export const EVERY_STATUS: MembershipSelection = { active: true, passive: true, former: true }

/** Active and Former without the Passive between them is never meant. */
export function isValidMembership({ active, passive, former }: MembershipSelection) {
  return !(active && former && !passive)
}

/** An audience also needs someone in it, while visibility may add nobody. */
export const audienceMembershipSchema = membershipFields
  .refine(isValidMembership)
  .refine(({ active, passive, former }) => active || passive || former)

export const visibilitySchema = membershipFields
  .extend({ csk: z.boolean(), choirs: z.array(z.enum(VISIBILITY_CHOIRS)).max(3) })
  .refine(isValidMembership)

export type Visibility = z.infer<typeof visibilitySchema>

/** Active and Passive members of these Choirs, or nobody without one. A Group by any other name adds nobody. */
export function visibleToChoirs(names: readonly string[]): Visibility {
  const choirs = VISIBILITY_CHOIRS.filter((choir) => names.includes(choir))
  return { csk: false, choirs, active: true, passive: true, former: false }
}

/** Nobody outside the audience, until a Choir is chosen. */
export const NOBODY_ELSE: Visibility = visibleToChoirs([])

/** Someone without a status, such as an account awaiting classification, counts as active in an audience. */
export function audienceStatus(status: keyof MembershipSelection | null | undefined) {
  return status ?? "active"
}
