import { createFileRoute } from "@tanstack/react-router"
import { loginRedirect } from "@/core/navigation/navigation-utils"

/** A signed-out caller goes to sign-in, then back to the protected page. */
export const Route = createFileRoute("/_app")({
  staticData: { shell: "required" },
  beforeLoad: ({ context, location }) => {
    if (!context.session) throw loginRedirect(location.href)
    return { session: context.session }
  }
})
