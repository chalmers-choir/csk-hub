import { app } from "@csk-hub/shared/core/config/app"
import { Link, useLocation, useRouterState } from "@tanstack/react-router"
import { MenuIcon } from "lucide-react"
import { motion } from "motion/react"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { isActiveRoute } from "@/core/navigation/navigation-utils"
import { cn } from "@/shared/utils"
import { DESTINATIONS } from "@/core/navigation/destinations"
import { MorphMenu } from "./MorphMenu"
import { isCurrentTab, reselectTab } from "./tab-reselection"
import type { NavLinkItem } from "./NavLinks"
import { springs } from "@/shared/ui/motion"

export interface MobileNavigationProps {
  items: NavLinkItem[]
  /** Shown on the menu button, since the links and their badges are hidden until it opens. */
  indicator?: ReactNode
}

/**
 * The signed-in menu on small screens: the menu button morphs into a panel of links, as the account menu does from the
 * avatar. The links fade in one after another, styled like the header's: the current section in its colour with a
 * glowing mark. The theme is in the account menu.
 */
export function MobileNavigation({ items, indicator }: MobileNavigationProps) {
  const t = useTranslations("Navigation")
  const pathname = useLocation({ select: (location) => location.pathname })
  const idle = useRouterState({ select: (state) => state.status === "idle" })
  return (
    <MorphMenu
      layoutId="navigation-menu"
      buttonLabel={t("openMenu")}
      panelLabel={app.name}
      button={
        <>
          <MenuIcon className="size-5" aria-hidden />
          {indicator}
        </>
      }
      // A floating disc, as the conversation screen's buttons: glass without its sheen, which looks off on small discs.
      buttonClassName="glass -inset-0.5 flex items-center justify-center bg-background/60 before:hidden hover:bg-muted"
      panelClassName="top-0 right-0 w-64"
    >
      {(close) => (
        <nav aria-label={t("primary")}>
          <ul className="flex flex-col gap-0.5">
            {items.map((item, index) => {
              const current = isActiveRoute(pathname, item.href)
              const Icon = DESTINATIONS[item.id].icon
              return (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{
                    opacity: 1,
                    x: 0,
                    transition: { ...springs.morph, delay: 0.1 + index * 0.04 }
                  }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                >
                  <Link
                    to={item.href}
                    aria-current={current ? "page" : undefined}
                    preload={isCurrentTab(pathname, item.href) ? false : undefined}
                    onClick={(event) => close(reselectTab(event, pathname, item.href, idle))}
                    className={cn(
                      "relative flex h-12 items-center gap-3 rounded-2xl px-4 font-medium text-base outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10 motion-safe:transition-[color,background-color,scale] motion-safe:active:scale-[0.98]",
                      current ? "text-(--nav-current)" : "text-foreground/80"
                    )}
                  >
                    {current ? (
                      <span aria-hidden="true" className="absolute inset-y-3.5 left-0 w-0.5 nav-mark" />
                    ) : null}
                    <Icon className="size-5 shrink-0" aria-hidden />
                    {item.label}
                    <span className="ml-auto flex">{item.badge}</span>
                  </Link>
                </motion.li>
              )
            })}
          </ul>
        </nav>
      )}
    </MorphMenu>
  )
}
