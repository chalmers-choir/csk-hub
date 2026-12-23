import { COMMITTEE_TYPES, groupTypeKey } from "@csk-hub/shared/core/org-structure"
import { isVacant, slotsGranting, yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { boardLink, committeeLink } from "@/features/org-structure/ui/command-state"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { boardRosterQuery } from "../../queries"
import { PeopleProvider } from "../PeopleContext"
import { YearBanner, YearStepper } from "../YearStepper"
import { SlotRow } from "./SlotRow"

export function BoardScreen({ year }: { year: string | undefined }) {
  const { data } = useSuspenseQuery(boardRosterQuery(year))
  const t = useTranslations("OrgAdmin")
  const types = useTranslations("Groups.types")
  const { slots, helpers, people, today, years, setUp } = data
  const vacant = slots.filter((slot) => isVacant(slot, today)).length
  return (
    <PeopleProvider people={people} today={today}>
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        <PageBreadcrumb />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold">{t("board.title")}</h1>
            {yearPhase(data.year, today) === "ended" ? null : (
              <p className="mt-1 text-sm text-muted-foreground">{t("board.vacancies", { count: vacant })}</p>
            )}
          </div>
          <YearStepper year={data.year} years={years} today={today} link={boardLink} />
        </div>
        <YearBanner year={data.year} today={today} setUp={setUp} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {slots.map((slot) => {
            const committee = COMMITTEE_TYPES.find((type) => slotsGranting([slot], type).length > 0)
            return (
              <Card key={slot.key}>
                <CardContent className="flex flex-col gap-2">
                  <SlotRow slot={slot} helpers={helpers[slot.key]} />
                  {committee ? (
                    <Link
                      {...committeeLink(committee, data.year)}
                      className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      {t("board.alsoIn", { committee: types(groupTypeKey(committee)) })}
                    </Link>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      </main>
    </PeopleProvider>
  )
}

export function BoardScreenSkeleton() {
  const t = useTranslations("OrgAdmin.board")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <PageBreadcrumb />
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-4xl" />
        ))}
      </div>
    </main>
  )
}
