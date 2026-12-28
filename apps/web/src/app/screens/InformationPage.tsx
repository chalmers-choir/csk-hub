import { Link } from "@tanstack/react-router"
import { type ReactNode, useId } from "react"
import { useTranslations } from "@/core/i18n/translations"

type InformationSection = { id: string; title: string; content: ReactNode }

export function InformationPage({
  path,
  title,
  intro,
  headerActions,
  sections
}: {
  path: "/privacy" | "/support"
  title: string
  intro: string
  headerActions?: ReactNode
  sections: InformationSection[]
}) {
  const t = useTranslations("Public.info")
  const contentsId = useId()

  return (
    <article className="pb-12">
      <header id={path.slice(1)} className="space-y-4 border-y py-8 sm:py-12">
        {headerActions}
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="max-w-prose text-base leading-relaxed text-muted-foreground sm:text-lg">{intro}</p>
      </header>

      <div className="grid items-start gap-10 pt-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
        <nav
          aria-labelledby={contentsId}
          className="rounded-lg bg-muted/60 p-4 lg:sticky lg:top-6 lg:[body:has([data-navigation])_&]:top-[calc(var(--header-height)_+_1.5rem)]"
        >
          <h2 id={contentsId} className="mb-3 text-sm font-semibold">
            {t("contents")}
          </h2>
          <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-1">
            {sections.map((section) => (
              <li key={section.id}>
                <Link to={path} search={true} hash={section.id} className="block rounded py-1 hover:underline">
                  {section.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="max-w-prose divide-y">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-6 space-y-3 py-6 first:pt-0">
              <h2 className="text-xl font-semibold tracking-tight">{section.title}</h2>
              {section.content}
            </section>
          ))}
        </div>
      </div>
    </article>
  )
}
