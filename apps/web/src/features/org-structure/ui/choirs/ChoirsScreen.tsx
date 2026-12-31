import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { choirsRosterQuery } from "../../queries"
import { ChoirsBoard } from "./ChoirsBoard"

export function ChoirsScreen() {
  const { data } = useSuspenseQuery(choirsRosterQuery)
  const t = useTranslations("OrgAdmin.choirs")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <ChoirsBoard choirs={data.choirs} people={data.people} dependents={data.dependents} today={data.today} />
    </main>
  )
}

export function ChoirsScreenSkeleton() {
  const t = useTranslations("OrgAdmin.choirs")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-96 rounded-4xl" />
        ))}
      </div>
    </main>
  )
}
