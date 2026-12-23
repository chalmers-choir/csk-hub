import type { DomainErrorAnswer } from "@/core/http"
import { deactivatedViewerAnswer } from "@/features/members/http"
import { messagingErrorAnswer } from "@/features/messaging/http"

/**
 * Every domain error a service may throw past its handler, with the API's answer to it.
 * `apiErrorHandler` tries these before the shared failures. A service that can return its
 * failure as a result does so instead; list an error here only when it is thrown from deep
 * inside a service, where a result would have to pass through every caller.
 */
export const domainErrors: readonly DomainErrorAnswer[] = [messagingErrorAnswer, deactivatedViewerAnswer]
