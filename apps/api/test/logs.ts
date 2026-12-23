import { spyOn } from "bun:test"
import { logger } from "@/core/logging"

/**
 * Captures the warnings and errors a test expects the application to log, so that the test can assert
 * them. Hold it with `using`: at the end of the scope, unexpected ones are printed again.
 */
export function captureLogs() {
  const warn = spyOn(logger, "warn").mockImplementation(() => {})
  const error = spyOn(logger, "error").mockImplementation(() => {})
  return {
    warn,
    error,
    [Symbol.dispose]() {
      warn.mockRestore()
      error.mockRestore()
    }
  }
}
