import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"

export type NewsScope = "personal" | "all"

export function NewsHeader({ children, scope = "personal" }: { children?: ReactNode; scope?: NewsScope }) {
  const t = useTranslations()
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
      <h1 className="font-heading text-2xl font-semibold">
        {t(scope === "all" ? "Navigation.routes.adminAllPosts" : "Posts.title")}
      </h1>
      {children}
    </div>
  )
}
