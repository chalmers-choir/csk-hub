import { applicationApi } from "@chalmers-choir/api"
import { fetchWithRequestId } from "@chalmers-choir/logging"
import { checkReuseMs, createCheckRunner } from "@chalmers-choir/maintenance/checks"
import type { Storage } from "@chalmers-choir/storage"
import { createConfiguredAuth } from "@/core/auth"
import type { Env } from "@/core/config/env"
import { createStorage } from "@/core/config/storage"
import { createDb } from "@/core/db"
import { type AuthMailer, authMailer } from "@/core/email"
import { runtimeFeatureChecks } from "@/core/feature-checks"
import { type ApiHost, createRequestResolver } from "@/core/http"
import { type ConnectActivityBroker, connectActivityBroker } from "@/core/realtime/broker"
import type { ActivityDeliveryDeps } from "@/core/realtime/delivery-access"
import { createOpsReceiver } from "@/core/ops/receiver"
import { createFileStorage } from "@/core/storage"
import { memberAvatarReadScope } from "@/features/members/avatar"
import { conversationActivityPolicy } from "@/features/messaging/activity"

/** How a process delivers the outbox. `wake` starts delivery after a write commits. */
type Delivery = { wake: () => void }

type HostOptions<D extends Delivery> = {
  /** Starts this process's outbox delivery. The host calls it only when realtime is on. */
  startDelivery: (deps: ActivityDeliveryDeps) => D
  /** Ends open event streams when the process stops. */
  shutdown?: AbortSignal
  /** Tests only: replaces the Redis connection `REDIS_URL` configures; `null` turns realtime off. */
  connectBroker?: ConnectActivityBroker | null
  /** Tests only: replaces the email client that sends Better Auth's emails. */
  mailer?: AuthMailer
  storage?: Storage
}

/** Connects to Redis at `REDIS_URL`, a new connection per call; `null` when it is unset. */
function brokerFromEnv(redisUrl: string | undefined): ConnectActivityBroker | null {
  return redisUrl ? () => connectActivityBroker(redisUrl) : null
}

/**
 * Builds the services an entry point serves the API with, once, from the application's
 * environment: the database, Better Auth and the emails it sends, session resolution, the
 * activity broker and delivery of Conversation activity. This is the one place that decides how
 * they connect. Returns the database and the delivery beside the host, so a process can stop
 * them; without Redis there is no delivery.
 */
export function createHost<D extends Delivery>(
  env: Env,
  {
    startDelivery,
    shutdown,
    connectBroker = brokerFromEnv(env.REDIS_URL),
    mailer = authMailer,
    storage = createStorage(env.runtime)
  }: HostOptions<D>
) {
  const database = createDb(env.DATABASE_URL)
  const files = createFileStorage(database, storage)
  const checks = createCheckRunner([
    ...runtimeFeatureChecks(env),
    { feature: "storage", run: () => files.check(), reuseMs: checkReuseMs }
  ])
  const ops = createOpsReceiver(env.runtime, checks, files)
  const auth = createConfiguredAuth(database, mailer, env)
  const delivery = connectBroker
    ? startDelivery({ database, policy: conversationActivityPolicy, connectBroker })
    : undefined
  const host: ApiHost = {
    auth,
    storage: files,
    ops,
    verifyAvatarRead:
      env.runtime.mode === "deployed"
        ? applicationApi(env.runtime).verifier(memberAvatarReadScope, { fetch: fetchWithRequestId })
        : undefined,
    database,
    // Writes must come from the public origin browsers use; Hub's own servers send it too.
    publicOrigin: new URL(env.APP_ORIGIN).origin,
    connectBroker,
    scheduleDelivery: delivery?.wake ?? (() => {}),
    shutdown,
    resolveRequest: createRequestResolver(auth, database)
  }
  return { host, database, delivery }
}
