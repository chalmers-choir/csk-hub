import { installBrowserErrorReporting } from "@chalmers-choir/logging/browser"
import { ApiRequestError } from "@/core/api-client/result"
import { isPreloadError } from "./use-deployment-recovery"

let reporter: ReturnType<typeof installBrowserErrorReporting> | undefined

export function startBrowserErrorReporting() {
  reporter = installBrowserErrorReporting({
    // HTTP failures are already logged by the API, and stale chunks recover through the router.
    ignore: (error) => error instanceof ApiRequestError || isPreloadError(error)
  })
  return () => {
    reporter?.dispose()
    reporter = undefined
  }
}

export function reportBrowserError(error: unknown) {
  reporter?.report(error)
}
