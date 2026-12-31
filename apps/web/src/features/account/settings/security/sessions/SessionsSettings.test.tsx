import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { settle } from "@test/settle"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot } from "react-dom/client"

// Isolate module mocks from the real logout and auth tests in the full suite.
if (process.env.CSK_SESSIONS_TEST_FILE !== import.meta.path) {
  test("session sign-out workflows in an isolated process", async () => {
    const child = Bun.spawn([process.execPath, "test", import.meta.path], {
      env: { ...process.env, CSK_SESSIONS_TEST_FILE: import.meta.path },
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
  const sessions = ["current", "other"].map((token) => ({ token, expiresAt: new Date(), userAgent: token }))
  const listSessions = mock(async () => ({ data: sessions }))
  const revokeSession = mock(async () => ({ error: null }))
  const logout = mock(async (): Promise<{ error: { message: string } | null }> => ({
    error: null
  }))
  const translate = (key: string) => key
  mock.module("@/core/auth/auth-client", () => ({ authClient: { listSessions, revokeSession } }))
  mock.module("@/core/navigation/logout", () => ({ logout }))
  const sessionChanged = mock(async (_href: string) => {})
  mock.module("@/core/auth/session-sync", () => ({ useSessionChanged: () => sessionChanged }))
  mock.module("@/core/i18n/translations", () => ({
    useTranslations: () => translate,
    useFormatter: () => ({ dateTime: () => "date" })
  }))
  const { SessionsSettings } = await import("./sessions-settings")
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    listSessions.mockClear()
    revokeSession.mockReset().mockResolvedValue({ error: null })
    logout.mockReset().mockResolvedValue({ error: null })
    sessionChanged.mockClear()
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  async function signOut(label = "signOut") {
    await settle(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <SessionsSettings currentSessionToken="current" />
        </QueryClientProvider>
      )
    )
    const button = [...container.querySelectorAll("button")].find((element) => element.textContent === label)
    expect(button).toBeDefined()
    await settle(() => button?.click())
    return button
  }

  test("current-device sign-out uses the push-cleaning logout flow", async () => {
    await signOut()
    expect(logout).toHaveBeenCalledWith()
    expect(revokeSession).not.toHaveBeenCalled()
    expect(sessionChanged).toHaveBeenCalledWith("/login")
  })

  test("revoking another device leaves this browser's binding untouched", async () => {
    await signOut("delete")
    expect(revokeSession).toHaveBeenCalledWith({ token: "other" })
    expect(logout).not.toHaveBeenCalled()
    expect(sessionChanged).not.toHaveBeenCalled()
    expect(listSessions).toHaveBeenCalledTimes(2)
  })

  for (const failure of ["returned", "thrown"]) {
    test(`${failure} auth errors show localized feedback and release the pending button`, async () => {
      if (failure === "returned") logout.mockResolvedValue({ error: { message: "Auth error" } })
      else logout.mockRejectedValue(new Error("Network unavailable"))
      const button = await signOut()
      expect(container.textContent).toContain("sessionRevokeFailed")
      expect(button?.disabled).toBe(false)
      expect(sessionChanged).not.toHaveBeenCalled()
    })
  }
}
