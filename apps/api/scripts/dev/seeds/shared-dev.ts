#!/usr/bin/env bun
import { storage } from "@chalmers-choir/storage"
import { runtimeSchema } from "@/core/config/env"
import { createStorage } from "@/core/config/storage"
import { createFileStorage } from "@/core/storage"
import { DEMO_ACCOUNTS } from "./accounts"
import { seedDemoAvatars } from "./avatars"
import { createDb } from "@/core/db/client"
import { parseBookieServiceClient } from "./bookie-service-client"
import { seedDemo } from "./demo"
import { parseOpsServiceClient } from "./ops-service-client"
import { parsePortfolioServiceClients } from "./portfolio-service-clients"
import { parseSignInClients } from "./sign-in-clients"

/**
 * The only seed in the release image. Shared dev is public, so its password comes from the
 * environment and the example singers can't sign in. The image defaults to production, so the
 * deployment has to say that it is a development one.
 */
const {
  ENVIRONMENT,
  DATABASE_URL,
  DEMO_PASSWORD,
  DEMO_SIGN_IN_CLIENTS,
  DEMO_OPS_SERVICE_CLIENT,
  DEMO_BOOKIE_SERVICE_CLIENT,
  DEMO_SERVICE_CLIENTS
} = process.env
if (ENVIRONMENT !== "development") throw new Error("Demo data is only for deployments with ENVIRONMENT=development.")
if (!DATABASE_URL || !DEMO_PASSWORD || !DEMO_SIGN_IN_CLIENTS) {
  throw new Error("Set DATABASE_URL, DEMO_PASSWORD and DEMO_SIGN_IN_CLIENTS.")
}

const signInClients = parseSignInClients(DEMO_SIGN_IN_CLIENTS)
const opsServiceClient = parseOpsServiceClient(DEMO_OPS_SERVICE_CLIENT)
const bookieServiceClient = parseBookieServiceClient(DEMO_BOOKIE_SERVICE_CLIENT)
const portfolioServiceClients = parsePortfolioServiceClients(DEMO_SERVICE_CLIENTS)
if (signInClients.some((client) => client.settings.claimGroup === "bookie-access") && !bookieServiceClient) {
  throw Error("Set DEMO_BOOKIE_SERVICE_CLIENT to provision Bookie separately from its Login Client.")
}
const database = createDb(DATABASE_URL)
try {
  const { accounts, users, clients } = await seedDemo(database, {
    password: DEMO_PASSWORD,
    signInClients,
    opsServiceClient,
    bookieServiceClient,
    portfolioServiceClients
  })
  // Storage writes have their own transactions; only a fresh demo gets sample portraits.
  if (accounts.created === DEMO_ACCOUNTS.length) {
    const { runtime, APP_ORIGIN } = runtimeSchema.parse(process.env)
    // The DEV reset already uses this private Garage address for its bucket reset.
    const internal = process.env.S3_ENDPOINT === "http://csk-dev-garage:3900"
    if (
      internal &&
      (runtime.environment !== "development" ||
        process.env.S3_BUCKET !== "csk-hub" ||
        process.env.S3_REGION !== "garage")
    ) {
      throw new Error("Unexpected shared DEV storage settings")
    }
    const objects = internal ? storage(process.env) : createStorage(runtime)
    await seedDemoAvatars(database, createFileStorage(database, objects), APP_ORIGIN)
  }
  console.log(
    `Demo data is ready. Added ${accounts.created} accounts, ${users.created} singers and ${clients.created} clients.`
  )
} finally {
  await database.$client.end()
}
