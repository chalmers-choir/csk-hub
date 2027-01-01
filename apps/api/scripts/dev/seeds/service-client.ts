import { z } from "zod"

const credential = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(
      (value) => !/\s/.test(value) && [...value].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
    )
export const serviceClientCredentials = z.strictObject({ clientId: credential(512), clientSecret: credential(4096) })
export type SeedServiceClient = z.infer<typeof serviceClientCredentials>

export function parseServiceClient(value: string | undefined, setting: string): SeedServiceClient | undefined {
  if (!value) return undefined
  try {
    return serviceClientCredentials.parse(JSON.parse(value))
  } catch {
    throw new Error(`Invalid ${setting}; expected an object with clientId and clientSecret.`)
  }
}
