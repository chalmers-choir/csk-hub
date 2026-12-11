import { createRouter } from "@/core/http"
import { absenceReasonsRouter } from "./absence-reasons"
import { calendarRouter } from "./calendar"
import { eventManagementRouter } from "./events"
import { locationsRouter } from "./locations"
import { eventRegistrationRouter } from "./registrations"
import { rehearsalsRouter } from "./rehearsals"
import { eventResponseRouter } from "./responses"

/** Events, mounted under `/api/v1`. */
export const eventsRouter = createRouter()
  .route("/", eventManagementRouter)
  .route("/", locationsRouter)
  .route("/", absenceReasonsRouter)
  .route("/", rehearsalsRouter)
  .route("/", eventResponseRouter)
  .route("/", eventRegistrationRouter)
  // Last: its `/events/{eventId}` would answer the fixed `/events/…` paths above.
  .route("/", calendarRouter)
