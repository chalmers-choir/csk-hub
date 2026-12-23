import { defineRelations } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { logger } from "@/core/logging"
import * as authSchema from "./schema/auth"
import { secureConnection } from "./tls"

/** A database client for one connection string. Creating it reads no environment and opens no connection. */
export function createDb(url: string) {
  const db = drizzle({
    connection: secureConnection(url),
    relations: { ...defineRelations(authSchema), ...authSchema.authRelations }
  })
  // The pool reports an idle connection that drops, such as when PostgreSQL restarts, as an event.
  // Without a listener it would stop the process. The next query opens a new connection.
  db.$client.on("error", (error) => logger.warn("database.connection_lost", { err: error }))
  return db
}

export type Db = ReturnType<typeof createDb>
