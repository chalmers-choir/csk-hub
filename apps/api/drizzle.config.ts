import { defineConfig } from "drizzle-kit"
// Relative imports: drizzle-kit bundles this config without reading tsconfig paths.
import { withFormerNames } from "./src/core/config/former-names"
import { secureConnection } from "./src/core/db/tls"

// Which database this is was decided before drizzle-kit started: `.env` for local work, or
// the maintenance console, which passes its selected target in as DATABASE_URL.
const { DATABASE_URL } = withFormerNames()

if (!DATABASE_URL) {
  throw Error("DATABASE_URL is not set")
}

const { connectionString, ssl } = secureConnection(DATABASE_URL)
const connection = new URL(connectionString)

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/core/db/schema",
  out: "./drizzle",
  // v1's URL form excludes explicit TLS options. Use fields so Kit keeps our CA policy.
  dbCredentials: {
    host: connection.hostname.replace(/^\[|\]$/g, ""),
    port: Number(connection.port || 5432),
    user: decodeURIComponent(connection.username),
    password: decodeURIComponent(connection.password),
    database: decodeURIComponent(connection.pathname.slice(1)),
    ssl
  }
})
