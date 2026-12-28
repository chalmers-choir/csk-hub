import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
import { type ComponentProps, type ReactNode, useSyncExternalStore } from "react"
import { cn } from "@/shared/utils"
import { EnvironmentBadge } from "./EnvironmentBadge"
import { pageScrollTop } from "./PageScroller"

function subscribeToScroll(onScroll: () => void) {
  // Captured, because a scrolling pane's events don't bubble.
  document.addEventListener("scroll", onScroll, { capture: true, passive: true })
  return () => document.removeEventListener("scroll", onScroll, { capture: true })
}

type NavigationFrameProps = Omit<ComponentProps<"header">, "children"> & {
  links?: ReactNode
  end?: ReactNode
  /** The avatar: at the start on small screens, at the end from `md` up. It draws its own ring (`avatar-ring`). */
  account?: ReactNode
}

/**
 * On small screens the header sits above the page scroller so its position is independent of rubber-banding.
 * From `md` up it floats over the page and is `--header-height` tall.
 *
 * Collapsing: `CollapsingHeader` sets `data-collapsed` on it, and the title here, `TopNavigation` and the
 * `compact-nav` CSS variant read it.
 */
export function NavigationFrame({ links, end, account, ...props }: NavigationFrameProps) {
  const scrolled = useSyncExternalStore(subscribeToScroll, () => pageScrollTop() > 0)

  return (
    <>
      <header
        data-navigation=""
        className={cn(
          "group/nav relative top-0 z-50 shrink-0 max-md:[body:has([data-full-screen])_&]:hidden md:pointer-events-none md:fixed md:inset-x-0",
          // Keep the backdrop's compositing layer separate from the controls when scroll reaches the top.
          "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-0 before:h-[calc(100%_+_2.25rem)] before:[mask-image:linear-gradient(to_bottom,black_60%,transparent)] before:bg-background/80 before:backdrop-blur-lg",
          !scrolled && "before:opacity-0"
        )}
        {...props}
      >
        <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3 sm:px-6 md:h-(--header-height) lg:px-8">
          <div className="col-start-2 row-start-1 flex items-center gap-2 motion-safe:transition-opacity motion-safe:duration-300 md:col-start-1 md:justify-self-start md:group-data-collapsed/nav:opacity-0">
            <Link
              to="/"
              className="pointer-events-auto rounded-md font-semibold text-base tracking-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:flex md:h-11 md:items-center md:group-data-collapsed/nav:pointer-events-none"
            >
              {app.name}
            </Link>
            <EnvironmentBadge />
          </div>
          {links ? <div className="pointer-events-auto col-start-2 row-start-1 hidden md:block">{links}</div> : null}
          {end ? <div className="pointer-events-auto col-start-3 row-start-1 justify-self-end">{end}</div> : null}
          {account ? (
            <div className="pointer-events-auto relative z-10 col-start-1 row-start-1 justify-self-start md:col-start-3 md:justify-self-end md:p-2">
              {account}
            </div>
          ) : null}
        </div>
      </header>
      {/* The room the floating header takes, the same whether or not it is collapsed. */}
      <div aria-hidden="true" className="hidden h-(--header-height) shrink-0 md:block" />
    </>
  )
}
