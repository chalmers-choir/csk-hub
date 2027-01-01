import { groupTypeKey } from "@csk-hub/shared/core/org-structure"
import type { CommitteeOverview } from "@csk-hub/shared/features/org-structure/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { PeopleProvider } from "../PeopleContext"
import { committeesRosterQuery } from "../queries"
import { YearStepper } from "../YearStepper"
import { CommitteeDetails } from "./CommitteeDetails"
import { CommitteeList } from "./CommitteeList"

/**
 * Every committee of a year beside the roster of one. On a narrow screen it is either the list or,
 * once a committee is asked for, its roster.
 */
export function CommitteesScreen({
  committee: requestedCommittee,
  year: requestedYear
}: {
  committee: string | undefined
  year: string | undefined
}) {
  const { data } = useSuspenseQuery(committeesRosterQuery(requestedYear))
  const t = useTranslations("OrgAdmin")
  const committeeName = useCommitteeName()

  // A committee without a year may not have existed in the one stepped to, which leaves the list of those that did.
  const requested = data.committees.find(({ key }) => key === requestedCommittee)
  const selected = requested ?? data.committees[0]
  if (!selected) return null

  const showsList = !requested
  return (
    <PeopleProvider people={data.people} today={data.today}>
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className={cn("font-heading text-2xl font-semibold", !showsList && "max-md:hidden")}>
            {t("committees.title")}
          </h1>
          <YearStepper
            year={data.year}
            years={data.years}
            today={data.today}
            link={(year) => linkOptions({ to: "/admin/committees", search: { committee: requested?.key, year } })}
          />
        </div>
        <div className="grid gap-6 md:grid-cols-[15rem_1fr]">
          <CommitteeList
            roster={data}
            selectedKey={selected.key}
            committeeName={committeeName}
            className={cn(!showsList && "max-md:hidden")}
          />
          <CommitteeDetails
            roster={data}
            committee={selected}
            name={committeeName(selected)}
            className={cn(showsList && "max-md:hidden")}
          />
        </div>
      </main>
    </PeopleProvider>
  )
}

/** A committee without a year has a name of its own; the rest are named by their type. */
function useCommitteeName() {
  const types = useTranslations("Groups.types")

  return (committee: CommitteeOverview) => committee.name ?? types(groupTypeKey(committee.type))
}

export function CommitteesScreenSkeleton() {
  const t = useTranslations("OrgAdmin.committees")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <div className="grid gap-6 md:grid-cols-[15rem_1fr]">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl max-md:hidden" />
      </div>
    </main>
  )
}
