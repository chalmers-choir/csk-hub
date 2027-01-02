import { type BrowserSession, sessionScope } from "@/core/auth/session"
import { CommandError } from "@/shared/forms/command-state"
import {
  getPushSubscriptionBinding,
  getPushSubscriptionKey,
  subscribeUserToPush,
  unsubscribeUserFromPush
} from "./push-subscriptions"

/**
 * This browser's push subscription, and whether it is `bound` to the signed-in User. The two can differ: the
 * browser keeps its subscription when another User signs in. `unknown` means that Hub could not be asked.
 */
export type DevicePush = {
  subscription: PushSubscription | null
  permission: NotificationPermission
  binding: "bound" | "unbound" | "unsupported" | "unknown"
}

/** Why a change failed, named by its message in `PushNotifications`. */
export type DevicePushError = "blocked" | "notAllowed" | "notConfigured" | "subscribeFailed" | "unsubscribeFailed"

export function isPushSupported() {
  return (
    typeof navigator !== "undefined" &&
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  )
}

/** Push setup is only available for the signed-in member's own session. */
export function canUseDevicePush(session: BrowserSession | null | undefined) {
  return isPushSupported() && Boolean(sessionScope(session)) && !session?.session.impersonatedBy
}

async function serviceWorkerRegistration() {
  const registered = await navigator.serviceWorker.getRegistration("/")
  return registered ?? navigator.serviceWorker.register("/service-worker.js", { scope: "/", updateViaCache: "none" })
}

export async function readDevicePush(): Promise<DevicePush> {
  let subscription: PushSubscription | null = null
  const permission = Notification.permission
  try {
    const registration = await serviceWorkerRegistration()
    subscription = await registration.pushManager.getSubscription()
    if (!subscription) return { subscription, permission, binding: "unbound" }
    return { subscription, permission, binding: await getPushSubscriptionBinding(subscription.endpoint) }
  } catch {
    // What the browser holds is kept, so that it can be removed even when Hub can't be reached.
    return { subscription, permission, binding: "unknown" }
  }
}

export function devicePushEnabled(push: DevicePush): push is DevicePush & { subscription: PushSubscription } {
  return push.binding === "bound" && push.permission === "granted" && Boolean(push.subscription)
}

export function devicePushNeedsSetup(push: DevicePush | undefined) {
  return Boolean(push && push.binding !== "unknown" && push.binding !== "unsupported" && !devicePushEnabled(push))
}

function vapidKeyToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0))
}

async function requireNotificationPermission() {
  if (Notification.permission === "granted") return
  if ((await Notification.requestPermission()) !== "granted") throw new CommandError("notAllowed")
}

async function subscribeBrowser() {
  // Ask for the key before asking the member for permission, which would be for nothing without one.
  const key = await getPushSubscriptionKey()
  if (!key) throw new CommandError("notConfigured")
  await requireNotificationPermission()

  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: vapidKeyToUint8Array(key)
  })
}

/** Subscribes this browser, or takes over the subscription it already has, for the signed-in User. */
export async function enablePush(existing: PushSubscription | null): Promise<DevicePush> {
  if (Notification.permission === "denied") throw new CommandError("blocked")
  try {
    if (existing) await requireNotificationPermission()
    const subscription = existing ?? (await subscribeBrowser())
    await subscribeUserToPush(subscription.toJSON())
    return { subscription, permission: Notification.permission, binding: "bound" }
  } catch (error) {
    if (error instanceof CommandError) throw error
    const refused = error instanceof DOMException && error.name === "NotAllowedError"
    throw new CommandError(refused ? "notAllowed" : "subscribeFailed")
  }
}

/** Stops notifications for the signed-in User. Leaves the browser's subscription alone if it was not theirs. */
export async function disablePush(subscription: PushSubscription): Promise<DevicePush> {
  try {
    const { removed } = await unsubscribeUserFromPush(subscription.endpoint)
    const removedFromBrowser = removed && (await subscription.unsubscribe())
    return {
      subscription: removedFromBrowser ? null : subscription,
      permission: Notification.permission,
      binding: "unbound"
    }
  } catch {
    throw new CommandError("unsubscribeFailed")
  }
}

/** Removes a subscription that isn't bound to the signed-in User from this browser. */
export async function removeFromBrowser(subscription: PushSubscription): Promise<DevicePush> {
  const removed = await subscription.unsubscribe().catch(() => false)
  if (!removed) throw new CommandError("unsubscribeFailed")
  return { subscription: null, permission: Notification.permission, binding: "unbound" }
}
