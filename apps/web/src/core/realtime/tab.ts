import { TAB_HEADER } from "@csk-hub/shared/core/realtime/events"

/**
 * Names this page load, so that it can recognise its own changes when they come back as live updates.
 * Browsers have no `randomUUID` over plain HTTP, as when a phone opens a development server.
 */
export const tabId = "randomUUID" in crypto ? crypto.randomUUID() : undefined

export const tabHeaders = tabId ? { [TAB_HEADER]: tabId } : undefined
