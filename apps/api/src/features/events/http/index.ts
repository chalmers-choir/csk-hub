import { createRouter } from "@/core/http"
import { absenceReasonsRouter } from "./absence-reasons"
import { eventAttendanceRouter } from "./attendance"
import { calendarRouter } from "./calendar"
import { eventChangesRouter } from "./event-changes"
import { eventFormRouter } from "./event-form"
import { eventPageRouter } from "./event-page"
import { locationsRouter } from "./locations"
import { managedEventsRouter } from "./managed-events"
import { eventRegistrationRouter } from "./registrations"
import { rehearsalsRouter } from "./rehearsals"
import { eventResponseRouter } from "./responses"

/** Events, mounted under `/api/v1`. */
export const eventsRouter = createRouter()
  .route("/", managedEventsRouter)
  .route("/", eventFormRouter)
  .route("/", eventChangesRouter)
  .route("/", locationsRouter)
  .route("/", absenceReasonsRouter)
  .route("/", rehearsalsRouter)
  .route("/", eventResponseRouter)
  .route("/", eventAttendanceRouter)
  .route("/", eventRegistrationRouter)
  .route("/", calendarRouter)
  // Last: its `/events/{eventId}` would answer the fixed `/events/…` paths above.
  .route("/", eventPageRouter)
