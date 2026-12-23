import { spyOn } from "bun:test"
import { logger } from "@/core/logging"

/**
 * Captures the warnings, errors and audit events a test expects the application to log, so that the
 * test can assert them. Hold it with `using`: at the end of the scope, unexpected ones are printed again.
 */
export function captureLogs() {
  const warn = spyOn(logger, "warn").mockImplementation(() => {})
  const error = spyOn(logger, "error").mockImplementation(() => {})
  // The test setup already mocks audit events, so calls from before this scope would count.
  const audit = spyOn(logger, "audit").mockClear()
  return {
    audit,
    warn,
    error,
    [Symbol.dispose]() {
      warn.mockRestore()
      error.mockRestore()
      audit.mockClear()
    }
  }
}
