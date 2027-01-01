import { Link, useLocation } from "@tanstack/react-router"
import { Suspense } from "react"
import { isActiveRoute } from "@/core/navigation/navigation-utils"
import { buttonVariants } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"
import type { DestinationId } from "@/core/navigation/destinations"
import type { AppPath } from "@/core/navigation/navigation-utils"

export type NavLinkItem = { id: DestinationId; href: AppPath; label: string; badge?: React.ReactNode }

export interface NavLinksProps {
  items: NavLinkItem[]
}

/** Renders unmarked links until the pathname is known. */
export function NavLinks(props: NavLinksProps) {
  return (
    <Suspense fallback={<NavLinkList {...props} pathname={null} />}>
      <CurrentNavLinks {...props} />
    </Suspense>
  )
}

function CurrentNavLinks(props: NavLinksProps) {
  const pathname = useLocation({ select: (location) => location.pathname })
  return <NavLinkList {...props} pathname={pathname} />
}

function NavLinkList({ items, pathname }: NavLinksProps & { pathname: string | null }) {
  return (
    <ul className="flex items-center gap-1.5">
      {items.map((item) => {
        const active = pathname !== null && isActiveRoute(pathname, item.href)
        return (
          <li key={item.id}>
            <Link
              to={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "rounded-xl px-5 py-4",
                active && "bg-muted text-foreground"
              )}
            >
              {item.label}
              {item.badge}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
