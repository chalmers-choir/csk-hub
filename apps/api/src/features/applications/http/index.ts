import { createRouter } from "@/core/http"
import { accessRouter } from "./access"
import { notificationsRouter } from "./notifications"

const router = createRouter().route("/", notificationsRouter).route("/", accessRouter)
router.openAPIRegistry.registerComponent("securitySchemes", "ServiceBearer", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT"
})

/** What other CSK applications' servers may ask of Hub, mounted under `/api/v1`. */
export const applicationsRouter = router
