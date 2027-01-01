import { createRouter } from "@/core/http"
import { directoryRouter } from "./directory"
import { editProfileRouter } from "./edit-profile"
import { profileRouter } from "./profile"

export { avatarRouter } from "./avatar"
export { deactivatedViewerAnswer } from "./errors"

/** Members, mounted under `/api/v1`. */
export const membersRouter = createRouter()
  .route("/", directoryRouter)
  .route("/", profileRouter)
  .route("/", editProfileRouter)
