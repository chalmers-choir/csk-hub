import { createFileRoute, redirect } from "@tanstack/react-router"

/** Keep existing profile-editor links working after moving the editor into Settings. */
export const Route = createFileRoute("/_app/me/edit")({
  beforeLoad: () => {
    throw redirect({ to: "/me/settings", replace: true })
  }
})
