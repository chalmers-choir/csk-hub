import { z } from "zod"

export const validationMessageIds = {
  required: "validation.required",
  audienceTargetIncomplete: "validation.audienceTargetIncomplete",
  audienceRequired: "validation.audienceRequired",
  passwordTooShort: "validation.passwordTooShort",
  invalidEmail: "validation.invalidEmail",
  passwordsMismatch: "validation.passwordsMismatch"
} as const

export const minPasswordLength = 8

export const passwordSchema = z
  .string({ error: validationMessageIds.required })
  .min(1, validationMessageIds.required)
  .pipe(z.string().min(minPasswordLength, validationMessageIds.passwordTooShort))

export const normalizedEmailSchema = z
  .string({ error: validationMessageIds.required })
  .trim()
  .min(1, validationMessageIds.required)
  .pipe(z.email(validationMessageIds.invalidEmail).toLowerCase())
