import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, createRouter, jsonBody, requireMember } from "@/core/http"
import { withEventPermission } from "../access"
import { setEventLocation } from "../events"
import { changeEventStatus, deleteEvent } from "../lifecycle"
import { eventChanged, eventsAccess } from "./context"
import { eventIdParams, EventStatusSchema, violations } from "./schemas"

const changeEventStatusRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/{eventId}/status",
  operationId: "changeEventStatus",
  summary: "Publishes, cancels or reinstates an Event. A Published Event never returns to Draft.",
  tags: ["events"],
  request: {
    params: eventIdParams,
    ...jsonBody(z.object({ status: EventStatusSchema }).openapi("EventStatusChange"))
  },
  responses: { ...commandResponses("Changed."), 409: violations }
})

const deleteEventRoute = createRoute({
  method: "delete",
  middleware: requireMember,
  path: "/events/{eventId}",
  operationId: "deleteEvent",
  summary: "Deletes an Event in any status with everything recorded for it; the editor's `impact` says what.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: { ...commandResponses("Deleted."), 409: violations }
})

const setEventLocationRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/events/{eventId}/location",
  operationId: "setEventLocation",
  summary: "Changes only an Event's Location, keeping everything else it has.",
  tags: ["events"],
  request: {
    params: eventIdParams,
    ...jsonBody(z.object({ locationId: z.uuid().nullable() }).openapi("EventLocationChange"))
  },
  responses: { ...commandResponses("Saved."), 409: violations }
})

/** Changes made to an Event outside its form: its status, its deletion and its Location. */
export const eventChangesRouter = createRouter()
  .openapi(changeEventStatusRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId } = c.req.valid("param")
    const { status } = c.req.valid("json")
    const result = await withEventPermission(access, { action: "event.changeStatus", eventId }, (database, actorId) =>
      changeEventStatus(database, { eventId, status, actorId })
    )
    return eventChanged(c, result)
  })
  .openapi(deleteEventRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId } = c.req.valid("param")
    const result = await withEventPermission(access, { action: "event.delete", eventId }, (database) =>
      deleteEvent(database, eventId, c.var.services.storage)
    )
    return eventChanged(c, result)
  })
  .openapi(setEventLocationRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId } = c.req.valid("param")
    const { locationId } = c.req.valid("json")
    const result = await withEventPermission(access, { action: "event.update", eventId }, (database) =>
      setEventLocation(database, { eventId, locationId })
    )
    return eventChanged(c, result)
  })
