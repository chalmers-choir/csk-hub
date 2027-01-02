import { createRootRouteWithContext, HeadContent, Outlet, redirect, useMatches } from "@tanstack/react-router"
import { lazy, Suspense } from "react"
import { PendingScreen, RouteError } from "@/app/ErrorScreens"
import type { RouterContext } from "@/app/pages"
import { canonicalPathname } from "@/core/auth/route-access"
import { SessionLookupError, sessionQuery, sessionScope, useSession } from "@/core/auth/session"
import { appTitle } from "@/core/navigation/page-title"

/**
 * Every page: a path with a locale prefix or a trailing slash goes to its canonical path, then the
 * session (loaded once, then cached) joins the context of every route below. The tab is titled
 * "CSK Hub" unless the page's own `head` names it (`pageTitle`).
 *
 * There is no not-found boundary here: a page that throws `notFound()` renders "Page not found" in
 * its own place, inside its layout. A path no page claims lands on the shell's `$` splat.
 */
export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context, location }) => {
    const pathname = canonicalPathname(location.pathname)
    if (pathname !== location.pathname) {
      const suffix = location.href.match(/[?#].*$/)?.[0] ?? ""
      throw redirect({ href: pathname + suffix, replace: true })
    }
    const publicAuth = ["/login", "/two-factor", "/forgot-password", "/reset-password", "/sign-in-error"].includes(
      pathname
    )
    try {
      return {
        session: await context.queryClient.query({
          ...sessionQuery,
          staleTime: "static",
          ...(publicAuth ? { retry: false } : {})
        })
      }
    } catch (error) {
      // The sign-in/recovery forms don't require a current session. Let them run when its
      // lookup is unavailable, but do not cache a signed-out result or load a protected route.
      if (error instanceof SessionLookupError && publicAuth) return { session: undefined }
      throw error
    }
  },
  head: () => appTitle,
  component: Root,
  errorComponent: RouteError
})

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** Layout only. The _app route owns the sign-in guard; optional pages also render publicly. */
    shell?: "required" | "optional"
    /** Shown inside the page of the route above, which stays in place when this one opens. */
    pane?: true
  }
}

const SignedInShell = lazy(() =>
  import("@/app/shell/SignedInShell").then((module) => ({ default: module.SignedInShell }))
)

function Root() {
  return (
    <>
      <HeadContent />
      <ShellOutlet />
    </>
  )
}

function ShellOutlet() {
  const shell = useMatches({
    select: (matches) => matches.findLast((match) => match.staticData.shell)?.staticData.shell
  })
  const session = useSession()

  if (!shell) return <Outlet />
  if (!session) return shell === "optional" ? <Outlet /> : null

  return (
    <Suspense fallback={<PendingScreen />}>
      <SignedInShell key={sessionScope(session)}>
        <Outlet />
      </SignedInShell>
    </Suspense>
  )
}
