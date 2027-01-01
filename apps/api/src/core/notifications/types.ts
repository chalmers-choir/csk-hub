export type NotificationSubscription = {
  endpoint: string
  expirationTime?: number | null
  keys: { p256dh: string; auth: string }
  userAgent?: string | null
  deviceLabel?: string | null
}

export type NotificationDeliveryFailureCategory =
  | "invalidSubscription"
  | "subscriptionGone"
  | "providerRejected"
  | "timeout"
  | "transport"
  | "bookkeeping"

export type NotificationDeliveryDiagnostics = {
  accepted: number
  failed: number
  failureCategories: Partial<Record<NotificationDeliveryFailureCategory, number>>
}

export type NotificationDeliveryResult =
  | ({ success: true } & NotificationDeliveryDiagnostics)
  | ({
      success: false
      error: "noActiveSubscriptions" | "noRecipients" | "deliveryFailed"
    } & NotificationDeliveryDiagnostics)

export type PushNotification = {
  /** Defaults to the application name when omitted or empty. */
  title?: string
  body: string
  /** Opened on click: a path in Hub, such as a Post's permalink, or another CSK application's URL. */
  url?: string
  /** Collapses repeats: a newer notification with the same tag replaces the older one. Use `<feature>:<id>`. */
  tag?: string
}
