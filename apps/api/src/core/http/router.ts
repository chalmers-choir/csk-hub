import { type Hook, OpenAPIHono } from "@hono/zod-openapi"
import type { Context, ErrorHandler, Env as HonoEnv } from "hono"
import { HTTPException } from "hono/http-exception"
import { AuthorizationDeniedError } from "@/core/authz/authorization"
import { logger } from "@/core/logging"
import { apiError, forbidden, internalError, notFound, unauthenticated, validationFailure, zodIssues } from "./errors"
import type { ApiEnv } from "./request-context"

/** How a router or route answers path parameters its schema refuses. */
export type ValidationOptions = Readonly<{
  /**
   * Answers a refused path parameter instead of `VALIDATION_FAILED`. A resource whose id is
   * malformed does not exist, so a route that hides existence answers it like a missing one.
   */
  invalidParams?: (c: Context) => Response
}>

/**
 * The validation hook every router uses: refused input is answered with `VALIDATION_FAILED`
 * before the handler runs, and refused path parameters with `invalidParams` when given. Pass it
 * as `.openapi(route, handler, validationHook(options))` for one route that differs from its router.
 */
export function validationHook<Env extends HonoEnv = ApiEnv, Answer = Response>({
  invalidParams
}: ValidationOptions = {}): Hook<unknown, Env, string, Answer | undefined> {
  // Typed as the route's own responses, so it can be passed to `.openapi()`; the route documents these failures.
  return (result, c) => {
    if (result.success) return
    if (result.target === "param" && invalidParams) return invalidParams(c) as Answer
    return validationFailure(c, zodIssues(result.error)) as Answer
  }
}

/**
 * A router for a group of operations. Each `http/` file declares its `createRoute` constants and
 * exports one chained router, `createRouter().openapi(route, handler)…`; the feature's
 * `http/index.ts` combines them with `.route("/", router)`. Handlers read their input with
 * `c.req.valid(target)`; invalid input never reaches them (see `validationHook`).
 *
 * A feature whose middleware hands its handlers more context names it in `Env`, which extends
 * `ApiEnv`.
 */
export function createRouter<Env extends ApiEnv = ApiEnv>(options: ValidationOptions = {}) {
  return new OpenAPIHono<Env>({ defaultHook: validationHook<Env>(options) })
}

/** How the API answers one domain error class that a service throws. Build it with `answerDomainError`. */
export type DomainErrorAnswer = Readonly<{
  matches: (error: Error) => boolean
  answer: (error: Error, c: Context) => Response | Promise<Response>
}>

/**
 * Answers `ErrorClass` with `answer` wherever a handler lets it escape. For a domain error thrown
 * deep inside a service, where returning a result would reach through every caller; the API lists
 * every such answer in one place (`api/domain-errors.ts`).
 */
export function answerDomainError<E extends Error>(
  ErrorClass: abstract new (...args: never[]) => E,
  answer: (error: E, c: Context) => Response | Promise<Response>
): DomainErrorAnswer {
  return {
    matches: (error) => error instanceof ErrorClass,
    answer: (error, c) => answer(error as E, c)
  }
}

/**
 * The API's one error handler. It answers the registered domain errors first, then maps the
 * shared failures to stable codes. Authorization denials disclose neither resource existence
 * nor actor details: no actor is 401, anything else 403. Features map denials to 404 themselves
 * where existence must stay hidden. Anything else is logged and answered 500.
 */
export function apiErrorHandler(domainErrors: readonly DomainErrorAnswer[]): ErrorHandler<ApiEnv> {
  return (error, c) => {
    const domainError = domainErrors.find((entry) => entry.matches(error))
    if (domainError) return domainError.answer(error, c)
    if (error instanceof AuthorizationDeniedError) {
      return error.actor ? forbidden(c) : unauthenticated(c)
    }
    if (error instanceof HTTPException) {
      switch (error.status) {
        case 400:
          return validationFailure(c, [])
        case 401:
          return unauthenticated(c)
        case 403:
          return forbidden(c)
        case 404:
          return notFound(c)
        case 413:
          return apiError(c, 413, "PAYLOAD_TOO_LARGE")
      }
    }
    logger.error("api.unhandled_error", { err: error })
    return internalError(c)
  }
}
