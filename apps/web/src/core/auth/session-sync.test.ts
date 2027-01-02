import { afterEach, describe, expect, mock, test } from "bun:test"
import { createClient } from "@csk-hub/api-client/client"
import { MutationObserver, noop, QueryClient, QueryObserver } from "@tanstack/react-query"
import { ApiRequestError } from "@/core/api-client/result"

const member = { user: { id: "member", banned: false }, session: { id: "session" } }
let signedIn: unknown = member
let sessionError: { status: number } | null = null
const getSession = mock(async (_options: unknown) => ({ data: signedIn, error: sessionError }))
mock.module("./auth-client", () => ({ authClient: { getSession } }))
const { sessionQuery } = await import("./session")
const { connectSessionSync } = await import("./session-sync")

const unauthenticated = new ApiRequestError(401, { code: "UNAUTHENTICATED" })
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

let disconnect = () => {}
afterEach(() => {
  disconnect()
  signedIn = member
  sessionError = null
  getSession.mockClear()
})

/** A tab: its query client, router and API client, connected to the other tabs. */
async function openTab() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = { invalidate: mock(async () => {}) }
  const answer = mock(async (_request: Request) => new Response(null, { status: 401 }))
  const apiClient = createClient({ baseUrl: "http://hub.test", fetch: answer as unknown as typeof fetch })
  const sync = connectSessionSync({ queryClient, router, apiClient })
  disconnect = sync.disconnect
  await queryClient.query(sessionQuery)
  getSession.mockClear()
  return { queryClient, router, apiClient, sync }
}

/** Shows a read that answers 401, and waits until it failed. */
async function showUnauthenticatedRead(queryClient: QueryClient) {
  const observer = new QueryObserver(queryClient, {
    queryKey: ["on-screen"],
    queryFn: () => Promise.reject(unauthenticated)
  })
  let unsubscribe = () => {}
  await new Promise<void>((failed) => {
    unsubscribe = observer.subscribe((result) => {
      if (result.isError) failed()
    })
  })
  unsubscribe()
}

describe("session sync", () => {
  test("a reloaded session for another account drops the previous account's reads and writes, and rechecks the page", async () => {
    const { queryClient, router } = await openTab()
    queryClient.setQueryData(["current-profile"], { userId: "member" })

    signedIn = { user: { id: "another-member", banned: false }, session: { id: "another-session" } }
    queryClient.getMutationCache().build(queryClient, { mutationKey: ["unsent"] })
    await queryClient.query({ ...sessionQuery, staleTime: 0 })

    expect(queryClient.getMutationCache().getAll()).toEqual([])
    expect(queryClient.getQueryData(sessionQuery.queryKey)?.user.id).toBe("another-member")
    expect(queryClient.getQueryData(["current-profile"])).toBeUndefined()
    expect(router.invalidate).toHaveBeenCalledTimes(1)
  })

  test("a confirmed session 401 signs out and drops the previous account's reads and writes", async () => {
    const { queryClient, router, sync } = await openTab()
    queryClient.setQueryData(["current-profile"], { userId: "member" })
    queryClient.getMutationCache().build(queryClient, { mutationKey: ["unsent"] })
    sessionError = { status: 401 }
    await sync.reauthenticate()
    expect(queryClient.getQueryData(sessionQuery.queryKey)).toBeNull()
    expect(queryClient.getQueryData(["current-profile"])).toBeUndefined()
    expect(queryClient.getMutationCache().getAll()).toEqual([])
    expect(router.invalidate).toHaveBeenCalledTimes(1)
  })

  test("an unavailable session lookup does not replace the known identity with a signed-out result", async () => {
    const { queryClient, router, sync } = await openTab()
    queryClient.setQueryData(["current-profile"], { userId: "member" })
    sessionError = { status: 500 }
    await expect(sync.reauthenticate()).rejects.toThrow("Loading the session failed with 500.")
    expect(queryClient.getQueryData(sessionQuery.queryKey)?.user.id).toBe(member.user.id)
    expect(queryClient.getQueryData(sessionQuery.queryKey)?.session.id).toBe(member.session.id)
    expect(queryClient.getQueryData(["current-profile"])).toEqual({ userId: "member" })
    expect(router.invalidate).not.toHaveBeenCalled()
  })

  test("a write waiting for an earlier one is never sent once another tab changes the account", async () => {
    const { queryClient } = await openTab()
    const earlier = Promise.withResolvers<string>()
    const sent: string[] = []
    const write = (name: string) =>
      new MutationObserver(queryClient, {
        scope: { id: "in-order" },
        mutationFn: () => {
          sent.push(name)
          return earlier.promise
        }
      }).mutate()
    void write("earlier")
    void write("waiting")
    await settled()

    signedIn = { user: { id: "another-member", banned: false }, session: { id: "another-session" } }
    const otherTab = new BroadcastChannel("csk-hub:session-change")
    otherTab.postMessage(null)
    otherTab.close()
    await new Promise((resolve) => setTimeout(resolve, 20))
    earlier.resolve("saved")
    await settled()

    expect(queryClient.getQueryData(sessionQuery.queryKey)?.user.id).toBe("another-member")
    expect(sent).toEqual(["earlier"])
  })

  test("a reloaded session for the same account keeps the cached reads", async () => {
    const { queryClient, router } = await openTab()
    queryClient.setQueryData(["current-profile"], { userId: "member" })

    await queryClient.query({ ...sessionQuery, staleTime: 0 })

    expect(queryClient.getQueryData<{ userId: string }>(["current-profile"])).toEqual({ userId: "member" })
    expect(router.invalidate).not.toHaveBeenCalled()
  })

  test("a read on screen answering 401 reloads the session and rechecks the page", async () => {
    const { queryClient, router } = await openTab()

    await showUnauthenticatedRead(queryClient)
    await settled()

    expect(getSession).toHaveBeenCalledTimes(1)
    expect(router.invalidate).toHaveBeenCalledTimes(1)
  })

  test("a 401 from a read nobody watches is left to the page loader", async () => {
    const { queryClient } = await openTab()

    await queryClient.query({ queryKey: ["preloaded"], queryFn: () => Promise.reject(unauthenticated) }).catch(noop)
    await settled()

    expect(getSession).not.toHaveBeenCalled()
  })

  test("a command answering 401 reloads the session; a read through the API client does not", async () => {
    const { apiClient } = await openTab()

    await apiClient.get({ url: "/api/read" })
    await settled()
    expect(getSession).not.toHaveBeenCalled()

    await apiClient.post({ url: "/api/command" })
    await settled()
    expect(getSession).toHaveBeenCalledTimes(1)
  })

  test("concurrent 401s share one session reload", async () => {
    const { sync } = await openTab()

    await Promise.all([sync.reauthenticate(), sync.reauthenticate()])

    expect(getSession).toHaveBeenCalledTimes(1)
  })

  test("signing in or out reloads the session here and tells the other tabs to reload theirs", async () => {
    const { sync } = await openTab()
    const otherTab = new BroadcastChannel("csk-hub:session-change")
    const told = new Promise((resolve) => otherTab.addEventListener("message", resolve, { once: true }))

    await sync.sessionChanged()

    await told
    otherTab.close()
    expect(getSession).toHaveBeenCalledTimes(1)
  })

  test("another tab signing in or out reloads the session here", async () => {
    await openTab()
    const otherTab = new BroadcastChannel("csk-hub:session-change")

    otherTab.postMessage(null)
    otherTab.close()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(getSession).toHaveBeenCalledTimes(1)
  })

  test("disconnecting stops reacting to 401s", async () => {
    const { queryClient, apiClient, sync } = await openTab()
    sync.disconnect()

    await showUnauthenticatedRead(queryClient)
    await apiClient.post({ url: "/api/command" })
    await settled()

    expect(getSession).not.toHaveBeenCalled()
  })
})
