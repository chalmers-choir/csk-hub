import { createFileRoute, Outlet } from "@tanstack/react-router"
import { PublicPage } from "@/app/PublicPage"

/** Sign-in and recovery pages, open to everyone. */
export const Route = createFileRoute("/_public")({ component: PublicLayout })

function PublicLayout() {
  return (
    <PublicPage>
      <Outlet />
    </PublicPage>
  )
}
