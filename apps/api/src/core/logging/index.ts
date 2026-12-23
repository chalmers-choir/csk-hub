import { createLogger } from "@chalmers-choir/logging"

/** Pass IDs and counts as fields, never credentials, names or email addresses. */
export const logger = createLogger({ service: "csk-hub" })
