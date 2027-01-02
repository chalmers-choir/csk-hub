import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { settle } from "@test/settle"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { sessionQuery, sessionScope, type BrowserSession } from "@/core/auth/session"

// Bun's module mocks persist across files. Keep the translation and API stubs out of other tests.
if (process.env.CSK_PUSH_SETTINGS_TEST_FILE !== import.meta.path) {
  test("push settings workflows in an isolated process", async () => {
    const child = Bun.spawn([process.execPath, "test", import.meta.path], {
      env: { ...process.env, CSK_PUSH_SETTINGS_TEST_FILE: import.meta.path },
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

  const getBinding = mock(async (): Promise<"bound" | "unbound" | "unsupported"> => "unbound")
  const unsubscribe = mock(async () => true)
  const browserData = {
    endpoint: "https://fcm.googleapis.com/send/test",
    keys: { p256dh: "test-key", auth: "test-auth" }
  }
  const subscription = { endpoint: browserData.endpoint, unsubscribe, toJSON: () => browserData }
  const subscribe = mock(async () => ({ success: true }))
  const getSubscription = mock(async (): Promise<typeof subscription | null> => subscription)
  const browserSubscribe = mock(async () => subscription)
  const registration = { pushManager: { getSubscription, subscribe: browserSubscribe } }
  const register = mock(async () => registration)
  const getRegistration = mock(async (): Promise<typeof registration | undefined> => registration)
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker")
  const originalPushManager = Object.getOwnPropertyDescriptor(window, "PushManager")
  const originalNotification = Object.getOwnPropertyDescriptor(window, "Notification")
  const getKey = mock(async (): Promise<string | null> => "AQAB")

  const preferenceValues = { notifyMessages: false, notifyPosts: true }
  const readPreferences = mock(async () => ({ data: preferenceValues, response: new Response() }))
  const api = await import("@csk-hub/api-client")
  mock.module("@csk-hub/api-client", () => ({ ...api, getNotificationPreferences: readPreferences }))
  const translate = (key: string) => key
  mock.module("@/core/i18n/translations", () => ({ useTranslations: () => translate }))
  mock.module("./push-subscriptions", () => ({
    getPushSubscriptionBinding: getBinding,
    getPushSubscriptionKey: getKey,
    subscribeUserToPush: subscribe,
    unsubscribeUserFromPush: mock(),
    sendPushNotificationTest: mock()
  }))
  mock.module("./NotificationPreferenceSettings", () => ({ NotificationPreferenceSettings: () => null }))
  const { PushNotificationSettings } = await import("./PushNotificationSettings")
  const { usePushAttention } = await import("./use-device-push")
  const { warmNotificationPreferences, notificationPreferencesQuery } = await import("./queries")
  function Attention() {
    return usePushAttention() ? <span data-attention="" /> : null
  }
  let root: Root
  let container: HTMLDivElement

  beforeEach(() => {
    getBinding.mockReset().mockResolvedValue("unbound")
    unsubscribe.mockReset().mockResolvedValue(true)
    subscribe.mockReset().mockResolvedValue({ success: true })
    register.mockReset().mockResolvedValue(registration)
    getRegistration.mockReset().mockResolvedValue(registration)
    getSubscription.mockReset().mockResolvedValue(subscription)
    browserSubscribe.mockReset().mockResolvedValue(subscription)
    getKey.mockReset().mockResolvedValue("AQAB")
    readPreferences.mockReset().mockResolvedValue({ data: preferenceValues, response: new Response() })
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register, getRegistration, ready: Promise.resolve(registration) }
    })
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} })
    Object.defineProperty(window, "Notification", { configurable: true, value: { permission: "granted" } })
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    for (const [target, name, descriptor] of [
      [navigator, "serviceWorker", originalServiceWorker],
      [window, "PushManager", originalPushManager],
      [window, "Notification", originalNotification]
    ] as const) {
      if (descriptor) Object.defineProperty(target, name, descriptor)
      else Reflect.deleteProperty(target, name)
    }
  })

  async function renderSettings() {
    const client = new QueryClient()
    client.setQueryData(sessionQuery.queryKey, {
      user: { id: "member", role: "user" },
      session: { id: "current-session" }
    } as BrowserSession)
    await settle(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Attention />
          <PushNotificationSettings />
        </QueryClientProvider>
      )
    )
  }

  async function clickButton(label: string) {
    const button = [...container.querySelectorAll("button")].find((element) => element.textContent === label)
    expect(button).toBeDefined()
    await settle(() => button?.click())
  }

  test("preloads account choices without accessing the push service or requesting permission", async () => {
    const client = new QueryClient()
    const session = {
      user: { id: "member", role: "user" },
      session: { id: "current-session" }
    } as BrowserSession
    const requestPermission = mock(async () => "granted")
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "default", requestPermission }
    })
    await settle(() => warmNotificationPreferences(client, session))
    expect(client.getQueryData(notificationPreferencesQuery(sessionScope(session)).queryKey)).toEqual(preferenceValues)
    expect(readPreferences).toHaveBeenCalledTimes(1)
    expect(getRegistration).not.toHaveBeenCalled()
    expect(getSubscription).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()
    expect(browserSubscribe).not.toHaveBeenCalled()

    const impersonated = { ...session, session: { ...session.session, id: "other", impersonatedBy: "admin" } }
    await settle(() => warmNotificationPreferences(client, impersonated))
    expect(client.getQueryData(notificationPreferencesQuery(sessionScope(impersonated)).queryKey)).toBeUndefined()
    Reflect.deleteProperty(window, "PushManager")
    await settle(() => warmNotificationPreferences(client, { ...session, session: { ...session.session, id: "new" } }))
    expect(readPreferences).toHaveBeenCalledTimes(1)
  })

  test("the settings panel warms choices even when the browser has no subscription", async () => {
    getSubscription.mockResolvedValueOnce(null)
    const requestPermission = mock(async () => "granted")
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "default", requestPermission }
    })
    await renderSettings()
    expect(container.textContent).toContain("disabled")
    expect(readPreferences).toHaveBeenCalledTimes(1)
    expect(requestPermission).not.toHaveBeenCalled()
    expect(browserSubscribe).not.toHaveBeenCalled()
  })

  test("unsupported endpoints offer browser removal without reconnect", async () => {
    getBinding.mockResolvedValue("unsupported")
    await renderSettings()
    expect(container.textContent).toContain("unsupportedSubscription")
    expect(container.querySelector("[data-attention]")).toBeNull()
    expect(container.textContent).not.toContain("reconnect")
    await clickButton("removeFromBrowser")
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("disabled")
  })

  test("a failed lookup stays unknown and offers retry and explicit browser removal", async () => {
    getBinding.mockRejectedValue(new Error("Network unavailable"))
    await renderSettings()
    expect(container.textContent).toContain("bindingUnknown")
    expect(container.querySelector("[data-attention]")).toBeNull()
    expect(container.textContent).not.toContain("unbound")
    getBinding.mockResolvedValue("bound")
    await clickButton("retry")
    expect(container.textContent).toContain("enabled")
    expect(container.textContent).not.toContain("deviceEnableFailed")
  })

  test("browser removal remains available when binding lookup is unavailable", async () => {
    getBinding.mockRejectedValue(new Error("Network unavailable"))
    await renderSettings()
    await clickButton("removeFromBrowser")
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("disabled")
  })

  test("an unbound subscription offers reconnect but never reports enabled", async () => {
    await renderSettings()
    expect(container.textContent).toContain("reconnect")
    expect(container.textContent).not.toContain("enabled")
    expect(container.querySelector("[data-attention]")).not.toBeNull()
    expect(getBinding).toHaveBeenCalledTimes(1)
  })

  test("focus refresh rechecks ownership without registering the service worker again", async () => {
    getRegistration.mockResolvedValueOnce(undefined)
    await renderSettings()
    expect(register).toHaveBeenCalledTimes(1)
    getBinding.mockResolvedValue("bound")
    await settle(() => window.dispatchEvent(new Event("focus")))
    expect(getBinding).toHaveBeenCalledTimes(2)
    expect(getRegistration).toHaveBeenCalledTimes(2)
    expect(register).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("enabled")
  })

  test("an existing browser subscription is only rebound after explicit consent", async () => {
    await renderSettings()
    expect(subscribe).not.toHaveBeenCalled()
    await clickButton("reconnect")
    expect(subscribe).toHaveBeenCalledWith(browserData)
    expect(container.textContent).toContain("enabled")
    expect(container.querySelector("[data-attention]")).toBeNull()
  })

  test("a failed server write remains repairable after refreshing browser state", async () => {
    subscribe.mockRejectedValueOnce(new Error("Storage unavailable"))
    await renderSettings()
    await clickButton("reconnect")
    expect(container.textContent).toContain("subscribeFailed")
    expect(container.textContent).not.toContain("enabled")
    await settle(() => window.dispatchEvent(new Event("focus")))
    await clickButton("reconnect")
    expect(container.textContent).toContain("enabled")
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  test("a focus lookup during enable cannot overwrite the successful subscription", async () => {
    getSubscription.mockResolvedValueOnce(null)
    const enabling = Promise.withResolvers<typeof subscription>()
    browserSubscribe.mockReturnValueOnce(enabling.promise)
    await renderSettings()
    await clickButton("enable")

    const staleLookup = Promise.withResolvers<typeof subscription | null>()
    getSubscription.mockReturnValueOnce(staleLookup.promise)
    await settle(() => window.dispatchEvent(new Event("focus")))
    await settle(() => enabling.resolve(subscription))
    await settle(() => staleLookup.resolve(null))

    expect([...container.querySelectorAll("button")].map((button) => button.textContent)).toContain("disable")
    expect(container.textContent).not.toContain("disabled")
  })

  test("a new browser subscription uses the key the server gives", async () => {
    getSubscription.mockResolvedValueOnce(null)
    await renderSettings()
    await clickButton("enable")

    expect(getKey).toHaveBeenCalledTimes(1)
    expect(browserSubscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([1, 0, 1])
    })
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  test("without a server key, says push isn't configured and asks for no permission", async () => {
    getSubscription.mockResolvedValueOnce(null)
    getKey.mockResolvedValue(null)
    const requestPermission = mock(async () => "granted")
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "default", requestPermission }
    })
    await renderSettings()
    await clickButton("enable")

    expect(container.textContent).toContain("notConfigured")
    expect(requestPermission).not.toHaveBeenCalled()
    expect(browserSubscribe).not.toHaveBeenCalled()
  })

  test("rebinding an existing browser subscription needs no key", async () => {
    await renderSettings()
    await clickButton("reconnect")

    expect(getKey).not.toHaveBeenCalled()
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  test("a denied browser permission is not shown as enabled, even with an old binding", async () => {
    const requestPermission = mock(async () => "denied")
    getBinding.mockResolvedValue("bound")
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "denied", requestPermission }
    })
    await renderSettings()
    expect(container.querySelector("[data-attention]")).not.toBeNull()
    expect(container.textContent).toContain("blockedHelp")
    expect(container.textContent).not.toContain("enabled")
    expect(requestPermission).not.toHaveBeenCalled()
  })

  test("a browser without PushManager has no setup badge or speculative activity", async () => {
    Reflect.deleteProperty(window, "PushManager")
    await renderSettings()
    expect(container.querySelector("[data-attention]")).toBeNull()
    expect(container.textContent).toContain("notSupported")
    expect(getRegistration).not.toHaveBeenCalled()
    expect(getBinding).not.toHaveBeenCalled()
  })

  test("an older focus lookup cannot replace a newer confirmed binding", async () => {
    await renderSettings()
    const staleLookup = Promise.withResolvers<typeof subscription | null>()
    getSubscription.mockReturnValueOnce(staleLookup.promise)
    await settle(() => window.dispatchEvent(new Event("focus")))

    getBinding.mockResolvedValue("bound")
    await settle(() => window.dispatchEvent(new Event("focus")))
    await settle(() => staleLookup.resolve(null))

    expect([...container.querySelectorAll("button")].map((button) => button.textContent)).toContain("disable")
    expect(container.textContent).not.toContain("disabled")
  })
}
