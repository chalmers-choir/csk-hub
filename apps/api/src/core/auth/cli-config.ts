// Better Auth's CLI reads this module's `auth` export to generate the auth schema.
import { getEnv } from "@/core/config/env"
import { createDb } from "@/core/db"
import { authMailer } from "@/core/email"
import { createConfiguredAuth } from "./auth"

export const auth = createConfiguredAuth(createDb(getEnv().DATABASE_URL), authMailer)
