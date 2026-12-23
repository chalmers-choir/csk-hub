import { afterAll, afterEach, beforeEach, expect, jest, mock, test } from "bun:test"

const signOut = mock(async () => ({ error: null }))
const revoke = mock(async (_endpoint: string) => true)
const unsubscribe = mock(async () => true)
const getSubscription = mock(async () => ({ endpoint: "https://fcm.googleapis.com/send/test", unsubscribe }))
const getRegistration = mock(async () => ({ pushManager: { getSubscription } }))
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator")

mock.module("@/core/auth/auth-client", () => ({ authClient: { signOut } }))
mock.module("@csk-hub/api-client", () => ({
  removePushSubscription: async ({ body }: { body: { endpoint: string } }) => ({
    data: { removed: await revoke(body.endpoint) }
  })
}))
const { logout } = await import("./logout")

afterEach(() => jest.useRealTimers())

beforeEach(() => {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { serviceWorker: { getRegistration } }
  })
  signOut.mockReset().mockResolvedValue({ error: null })
  revoke.mockReset().mockResolvedValue(true)
  unsubscribe.mockReset().mockResolvedValue(true)
  getSubscription.mockReset().mockResolvedValue({ endpoint: "https://fcm.googleapis.com/send/test", unsubscribe })
  getRegistration.mockReset().mockResolvedValue({ pushManager: { getSubscription } })
})

afterAll(() => {
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator)
  else Reflect.deleteProperty(globalThis, "navigator")
})

test("revokes the owned binding and removes browser push before signing out", async () => {
  await logout()
  expect(revoke).toHaveBeenCalledWith("https://fcm.googleapis.com/send/test")
  expect(unsubscribe).toHaveBeenCalledTimes(1)
  expect(unsubscribe.mock.invocationCallOrder[0]).toBeLessThan(signOut.mock.invocationCallOrder[0])
})

test("failed server revocation still removes browser push and signs out", async () => {
  revoke.mockRejectedValue(new Error("Network unavailable"))
  await expect(logout()).resolves.toMatchObject({ error: null })
  expect(unsubscribe).toHaveBeenCalledTimes(1)
  expect(signOut).toHaveBeenCalledTimes(1)
})

for (const [name, operation] of [
  ["registration lookup", getRegistration],
  ["subscription lookup", getSubscription],
  ["browser unsubscribe", unsubscribe]
] as const) {
  test(`failed ${name} never prevents sign-out`, async () => {
    operation.mockRejectedValue(new Error("Browser failure"))
    await expect(logout()).resolves.toMatchObject({ error: null })
    expect(signOut).toHaveBeenCalledTimes(1)
  })
}

test("a binding owned by another User is left untouched", async () => {
  revoke.mockResolvedValue(false)
  await logout()
  expect(unsubscribe).not.toHaveBeenCalled()
  expect(signOut).toHaveBeenCalledTimes(1)
})

for (const [name, operation] of [
  ["registration lookup", getRegistration],
  ["subscription lookup", getSubscription],
  ["server revocation", revoke],
  ["browser unsubscribe", unsubscribe]
] as const) {
  test(`stalled ${name} cannot hold logout past its cleanup deadline`, async () => {
    jest.useFakeTimers()
    const started = Promise.withResolvers<void>()
    operation.mockImplementationOnce(() => {
      started.resolve()
      return new Promise<never>(() => undefined)
    })
    const result = logout()
    await started.promise
    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    await Promise.resolve()
    expect(signOut).toHaveBeenCalledTimes(1)
    await expect(result).resolves.toMatchObject({ error: null })
  })
}

test("late revocation cannot start browser removal after logout", async () => {
  jest.useFakeTimers()
  const started = Promise.withResolvers<void>()
  const revocation = Promise.withResolvers<boolean>()
  revoke.mockImplementationOnce(() => {
    started.resolve()
    return revocation.promise
  })
  const result = logout()
  await started.promise
  jest.advanceTimersByTime(2_000)
  await result
  revocation.resolve(true)
  await Promise.resolve()
  await Promise.resolve()
  expect(unsubscribe).not.toHaveBeenCalled()
})

test("logout works without service-worker support", async () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} })
  await logout()
  expect(signOut).toHaveBeenCalledTimes(1)
})

test("auth transport errors still reach the caller", async () => {
  signOut.mockRejectedValue(new Error("Auth unavailable"))
  await expect(logout()).rejects.toThrow("Auth unavailable")
})
