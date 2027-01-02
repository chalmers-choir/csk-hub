import { createHash } from "node:crypto"
import { createClient } from "redis"
import { getEnv } from "@/core/config/env"
import { logger } from "@/core/logging"

export function activityStreamKey(userId: string) {
  const identity = createHash("sha256").update(userId).digest("hex")
  return `${getEnv().REDIS_KEY_PREFIX}:activity:${identity}`
}

/** A client with the application's connection policy, not yet connected. */
export function createBrokerClient(url: string) {
  return createClient({
    url,
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
    disableOfflineQueue: true,
    commandsQueueMaxLength: 100
  })
}

/**
 * Opens a new connection to Redis at `url`. Only the host calls it, to build the
 * `ConnectActivityBroker` everything else receives.
 */
export async function connectActivityBroker(url: string) {
  const client = createBrokerClient(url)
  client.on("error", (error) => logger.warn("realtime.redis.connection-error", { err: error }))
  try {
    await client.connect()
    return client
  } catch (error) {
    if (client.isOpen) client.destroy()
    throw error
  }
}

export type ActivityBroker = Awaited<ReturnType<typeof connectActivityBroker>>

/**
 * Opens a new broker connection on each call; the caller closes it. Each blocking reader owns its
 * connection; never share it with publishers or other tabs. The host builds it from `REDIS_URL`,
 * and passes `null` instead when realtime is off.
 */
export type ConnectActivityBroker = () => Promise<ActivityBroker>

/** Bounded, expiring per-User streams. Duplicate publications retain the same delivery identity. */
export async function publishActivity(client: ActivityBroker, userId: string, deliveryId: string) {
  await client
    .withCommandOptions({ timeout: 2_000 })
    .eval(
      "local id = redis.call('XADD', KEYS[1], 'MAXLEN', '~', '1000', '*', 'delivery', ARGV[1]); redis.call('EXPIRE', KEYS[1], 86400); return id",
      { keys: [activityStreamKey(userId)], arguments: [deliveryId] }
    )
}

/** Shared by non-blocking commands. A failed connection is replaced on the next call. */
export function createCommandBroker(connect: ConnectActivityBroker, shutdown?: AbortSignal): ConnectActivityBroker {
  let pending: Promise<ActivityBroker> | undefined
  shutdown?.addEventListener(
    "abort",
    () => {
      void pending?.then(
        (client) => {
          if (client.isOpen) client.destroy()
        },
        () => {}
      )
    },
    { once: true }
  )
  return async () => {
    shutdown?.throwIfAborted()
    pending ??= connect()
      .then((client) => {
        client.once("end", () => {
          pending = undefined
        })
        client.once("error", () => {
          pending = undefined
        })
        return client
      })
      .catch((error) => {
        pending = undefined
        throw error
      })
    return pending
  }
}
