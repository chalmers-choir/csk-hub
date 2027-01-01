import type { ApplicationId } from "@chalmers-choir/runtime"

/** The CSK applications that may notify Users through Hub. */
export const notifyingApplications = [
  "csk-bookie",
  "csk-ops",
  "chalmers-sangkor",
  "klokkylen",
  "utantill"
] as const satisfies ApplicationId[]

export type NotifyingApplication = (typeof notifyingApplications)[number]

export function isNotifyingApplication(value: string | undefined): value is NotifyingApplication {
  return notifyingApplications.some((application) => application === value)
}

/**
 * Lets an application send its own notifications and keep its Users' choices about them. Each has
 * its own scope, so none can speak for another.
 */
export function manageNotificationsScope(application: NotifyingApplication) {
  return `api:csk-hub.notifications.${application}.manage`
}
