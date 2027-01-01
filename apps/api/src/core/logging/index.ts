import { createLogger } from "@chalmers-choir/logging"
import type { PublicRuntime } from "@chalmers-choir/runtime"

/** Pass IDs and counts as fields, never credentials, names or email addresses. */
export let logger = createLogger({ service: "csk-hub" })

/** Use validated metadata once configuration is available; early imports can still log. */
export function configureLogger(runtime: PublicRuntime) {
  logger = createLogger({ runtime })
}
