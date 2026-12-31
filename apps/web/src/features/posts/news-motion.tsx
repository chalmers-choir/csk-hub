import { useNavigate, useRouterState } from "@tanstack/react-router"
import { LoaderCircle, Search } from "lucide-react"
import { AnimatePresence, MotionConfig, motion } from "motion/react"
import type { FormEvent, ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"

const swap = {
  initial: { opacity: 0, scale: 0.5, rotate: -90 },
  animate: { opacity: 1, scale: 1, rotate: 0 },
  exit: { opacity: 0, scale: 0.5, rotate: 90 },
  transition: { duration: 0.15 }
} as const

/** Searching navigates to the feed with the query in the address, so a search can be bookmarked. */
export function NewsSearchForm({
  className,
  children,
  scope = "personal"
}: {
  className?: string
  children: ReactNode
  scope?: "personal" | "all"
}) {
  const navigate = useNavigate()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = String(new FormData(event.currentTarget).get("query") ?? "").trim()
    void navigate({ to: scope === "all" ? "/admin/all-posts" : "/news", search: { query: query || undefined } })
  }
  return (
    <form role="search" onSubmit={submit} className={className}>
      {children}
    </form>
  )
}

export function NewsSearchButton() {
  const pending = useRouterState({ select: (state) => state.status === "pending" })
  const t = useTranslations("Posts")
  return (
    <MotionConfig reducedMotion="user">
      <Button type="submit" disabled={pending} aria-busy={pending}>
        <span className="grid size-4 place-items-center" aria-hidden="true">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={pending ? "pending" : "idle"} className="flex" {...swap}>
              {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
            </motion.span>
          </AnimatePresence>
        </span>
        {t(pending ? "searching" : "search")}
      </Button>
    </MotionConfig>
  )
}
