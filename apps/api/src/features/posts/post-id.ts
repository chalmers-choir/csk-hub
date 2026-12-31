import { z } from "zod"

const postIdSchema = z.uuid()

/** Ids arrive from the address, so anything may. */
export function isPostId(value: string): boolean {
  return postIdSchema.safeParse(value).success
}
