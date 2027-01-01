import { $ } from "@hono/zod-openapi"
import { createRouter, requireMember } from "@/core/http"
import { accountsRouter } from "./accounts"
import { associationRouter } from "./association"
import { type UsersEnv, userAdministrator } from "./context"
import { invitationsRouter } from "./invitations"
import { userListRouter } from "./list"

/** User administration, mounted under `/api/v1`. */
export const usersRouter = $(createRouter<UsersEnv>().use("/users/*", requireMember, userAdministrator))
  .route("/", userListRouter)
  .route("/", invitationsRouter)
  .route("/", accountsRouter)
  .route("/", associationRouter)
