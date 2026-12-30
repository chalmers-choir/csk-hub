import { memoryStorage } from "@chalmers-choir/storage"
import { afterAll, describe, expect, mock, test } from "bun:test"
import { getEnv } from "@/core/config/env"
import { updateUserPreferences } from "@/core/preferences"
import type { ActivityBroker } from "@/core/realtime/broker"
import type { ActivityDeliveryDeps } from "@/core/realtime/delivery-access"
import { createTestDatabase, describeWithDatabase } from "../../test/database"
import { createTestMailer } from "../../test/mailer"
import { createHost } from "./host"

const env = getEnv()
const storage = memoryStorage()

/** A delivery that records what the host started it with. */
function recordingDelivery() {
  const started: ActivityDeliveryDeps[] = []
  const wake = mock()
  const startDelivery = (deps: ActivityDeliveryDeps) => {
    started.push(deps)
    return { wake }
  }
  return { started, wake, startDelivery }
}

describe("createHost", () => {
  test("gives delivery and the event stream the broker it was given", async () => {
    const connectBroker = mock(async () => ({}) as ActivityBroker)
    const { started, wake, startDelivery } = recordingDelivery()
    const { host, delivery } = createHost(env, { storage, startDelivery, connectBroker })

    expect(started).toHaveLength(1)
    expect(started[0]?.connectBroker).toBe(connectBroker)
    expect(started[0]?.database).toBe(host.database)
    expect(host.connectBroker).toBe(connectBroker)
    host.scheduleDelivery()
    expect(wake).toHaveBeenCalledTimes(1)
    expect(delivery).toBeDefined()
    // Building the host opens no connection.
    expect(connectBroker).not.toHaveBeenCalled()
  })

  test("without a broker starts no delivery, and scheduling delivery does nothing", () => {
    const { started, startDelivery } = recordingDelivery()
    const { host, delivery } = createHost(env, { storage, startDelivery, connectBroker: null })

    expect(started).toEqual([])
    expect(delivery).toBeUndefined()
    expect(host.connectBroker).toBeNull()
    expect(() => host.scheduleDelivery()).not.toThrow()
  })

  test("builds the broker from REDIS_URL, without connecting", () => {
    const { startDelivery } = recordingDelivery()
    const off = createHost({ ...env, REDIS_URL: undefined }, { storage, startDelivery })
    const on = createHost({ ...env, REDIS_URL: "redis://127.0.0.1:1" }, { storage, startDelivery })

    expect(off.host.connectBroker).toBeNull()
    expect(on.host.connectBroker).toBeFunction()
  })
})

const database = await createTestDatabase()

describeWithDatabase("createHost with a database", database, (t) => {
  const { mailer, sent } = createTestMailer()
  const { startDelivery } = recordingDelivery()
  const { host, database: pool } = createHost(
    { ...env, DATABASE_URL: t.url },
    { storage, startDelivery, connectBroker: null, mailer }
  )
  afterAll(async () => {
    await pool.$client.end()
    await t.drop()
  })

  test("Better Auth sends its emails through the host's mailer", async () => {
    const email = `${crypto.randomUUID()}@example.test`
    await host.auth.api.createUser({ body: { email, password: "host-test-password", name: "Singer" } })

    await host.auth.api.sendVerificationOTP({ body: { email, type: "email-verification" } })

    expect(sent).toEqual([{ kind: "sendVerificationOtp", to: email, locale: "sv", otp: expect.any(String) }])
  })

  test("Better Auth's emails are in the language the User saved", async () => {
    const email = `${crypto.randomUUID()}@Example.test`
    const { user } = await host.auth.api.createUser({ body: { email, password: "host-test-password", name: "Singer" } })
    await updateUserPreferences(pool, user.id, { locale: "de" })
    sent.length = 0

    await host.auth.api.sendVerificationOTP({ body: { email, type: "email-verification" } })
    await host.auth.api.requestPasswordReset({ body: { email } })
    await host.auth.api.signInMagicLink({ body: { email }, headers: new Headers() })

    expect(sent.map(({ kind, locale }) => ({ kind, locale }))).toEqual([
      { kind: "sendVerificationOtp", locale: "de" },
      { kind: "sendResetPassword", locale: "de" },
      { kind: "sendMagicLink", locale: "de" }
    ])
  })
})
