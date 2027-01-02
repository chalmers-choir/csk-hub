import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { settle } from "@test/settle"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot } from "react-dom/client"

// Isolate module mocks from the real authentication and API tests.
if (process.env.CSK_PRESENCE_TEST_FILE !== import.meta.path) {
  test("presence lookup cache in an isolated process", async () => {
    const child = Bun.spawn([process.execPath, "test", import.meta.path], {
      env: { ...process.env, CSK_PRESENCE_TEST_FILE: import.meta.path },
      stdout: "pipe",
      stderr: "pipe"
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ])
    if (exitCode !== 0) throw new Error(`${stdout}\n${stderr}`)
  })
} else {
  registerDom()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const session = (id: string) => ({ user: { id, banned: false }, session: { id: `${id}-session` } })
  let signedIn = session("viewer")
  const getSession = mock(async () => ({ data: signedIn, error: null }))
  mock.module("@/core/auth/auth-client", () => ({ authClient: { getSession } }))
  const onlineMembers = mock(async () => ({
    data: { userIds: ["member"] },
    response: new Response(null, { status: 200 })
  }))
  mock.module("@csk-hub/api-client", () => ({ onlineMembers }))
  const { sessionQuery } = await import("@/core/auth/session")
  const { useOnlineMembers, useWarmOnlineMembers } = await import("./OnlineIndicator")
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let client: QueryClient

  function Indicator() {
    const isOnline = useOnlineMembers(["member"])
    return isOnline("member") ? "online" : "unknown"
  }

  beforeEach(async () => {
    signedIn = session("viewer")
    onlineMembers.mockClear()
    client = new QueryClient()
    await client.fetchQuery(sessionQuery)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  })

  async function render(visible: boolean) {
    await settle(() =>
      root.render(<QueryClientProvider client={client}>{visible ? <Indicator /> : null}</QueryClientProvider>)
    )
  }

  test("quick revisits reuse the lookup, but changing session requires a new lookup", async () => {
    await render(true)
    expect(container.textContent).toBe("online")
    expect(onlineMembers).toHaveBeenCalledTimes(1)
    await render(false)
    await render(true)
    expect(container.textContent).toBe("online")
    expect(onlineMembers).toHaveBeenCalledTimes(1)

    signedIn = session("other-viewer")
    await settle(() => client.fetchQuery({ ...sessionQuery, staleTime: 0 }))
    expect(onlineMembers).toHaveBeenCalledTimes(2)
  })

  test("opening a group warms the same batched lookup that its members dialog reads", async () => {
    function Warm() {
      useWarmOnlineMembers(["member"])
      return null
    }
    await settle(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Warm />
        </QueryClientProvider>
      )
    )
    expect(onlineMembers).toHaveBeenCalledTimes(1)
    await render(true)
    expect(container.textContent).toBe("online")
    expect(onlineMembers).toHaveBeenCalledTimes(1)
  })

  test("a failed refresh hides a cached online indicator", async () => {
    await render(true)
    expect(container.textContent).toBe("online")
    onlineMembers.mockRejectedValueOnce(new Error("Network unavailable"))
    await settle(() => client.invalidateQueries({ queryKey: ["presence"] }))
    expect(container.textContent).toBe("unknown")
  })
}
