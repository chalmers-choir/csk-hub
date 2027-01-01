import { test as base } from "@playwright/test"
import { createAuth } from "../apps/api/src/core/auth/create-auth"
import { createDb } from "../apps/api/src/core/db/client"
import { isLocalDatabase } from "../apps/api/src/core/db/tls"
import { authMailer } from "../apps/api/src/core/email"
import type { E2EUser } from "./fixtures"
import { enableTotp, seedUser, type UserOptions } from "./seed-users"
import { required } from "./support"

type Users = {
  create: (name: string, options?: UserOptions) => Promise<E2EUser>
  withTotp: (name: string) => Promise<E2EUser & { totpSecret: string }>
  storeEmailToken: (identifier: (token: string) => string, value: string, expiresIn?: string) => Promise<string>
}

export const test = base.extend<{ users: Users }>({
  users: async ({ baseURL }, use) => {
    const url = required("E2E_DATABASE_URL")
    const secret = required("E2E_AUTH_SECRET")
    if (!isLocalDatabase(url)) throw new Error("Journey fixtures require a local database.")
    const database = createDb(url)
    const userIds: string[] = []
    const verificationIds: string[] = []
    try {
      const auth = createAuth({
        database,
        baseURL: baseURL ?? required("E2E_BASE_URL"),
        requireEmailVerification: false,
        secret,
        mailer: authMailer
      })

      async function create(name: string, options?: UserOptions) {
        const user = await seedUser(database, auth, name, "journey", options)
        userIds.push(user.id)
        return user
      }

      await use({
        create,
        async withTotp(name) {
          const user = await create(name)
          return { ...user, totpSecret: await enableTotp(auth, user) }
        },
        // A negative interval makes the link expired on the same clock the API checks.
        async storeEmailToken(identifier, value, expiresIn = "1 hour") {
          const token = crypto.randomUUID().replaceAll("-", "")
          const id = crypto.randomUUID()
          await database.$client.query(
            "insert into verification (id, identifier, value, expires_at) values ($1, $2, $3, now() + $4::interval)",
            [id, identifier(token), value, expiresIn]
          )
          verificationIds.push(id)
          return token
        }
      })
    } finally {
      try {
        if (verificationIds.length) {
          await database.$client.query("delete from verification where id = any($1::text[])", [verificationIds])
        }
        if (userIds.length) {
          await database.$client.query('delete from "user" where id = any($1::text[])', [userIds])
        }
      } finally {
        await database.$client.end()
      }
    }
  }
})
