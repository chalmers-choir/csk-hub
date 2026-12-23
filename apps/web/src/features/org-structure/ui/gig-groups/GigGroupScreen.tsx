import { tenureStatus } from "@csk-hub/shared/features/org-structure/roster"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Badge } from "@/shared/ui/base/badge"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { gigGroupQuery } from "../../queries"
import { GroupNameActions } from "../committees/GroupNameDialogs"
import { PeopleProvider } from "../PeopleContext"
import { SlotRow } from "../positions/SlotRow"
import { LineUp } from "./LineUp"

export function GigGroupScreen({ groupId }: { groupId: string }) {
  const { data } = useSuspenseQuery(gigGroupQuery(groupId))
  const t = useTranslations("Groups")
  const { gigGroup, people, today } = data
  const current = gigGroup.members.filter((member) => tenureStatus(member, today) === "current")
  return (
    <PeopleProvider people={people} today={today}>
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        <PageBreadcrumb current={gigGroup.name} />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="flex flex-wrap items-center gap-2 font-heading text-2xl font-semibold">
            {gigGroup.name}
            {gigGroup.active ? null : <Badge variant="secondary">{t("archived")}</Badge>}
          </h1>
          {gigGroup.active ? (
            <div className="flex flex-wrap gap-2">
              <GroupNameActions groupId={gigGroup.id} name={gigGroup.name} />
            </div>
          ) : null}
        </div>
        {gigGroup.active ? (
          <Card size="sm" className="max-w-md">
            <CardContent>
              <SlotRow slot={gigGroup.leader} only={current.map(({ userId }) => userId)} />
            </CardContent>
          </Card>
        ) : null}
        {/* A line-up being edited belongs to one gig group. */}
        <LineUp key={gigGroup.id} gigGroup={gigGroup} />
      </main>
    </PeopleProvider>
  )
}

export function GigGroupScreenSkeleton() {
  const t = useTranslations("OrgAdmin.gigGroups")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <PageBreadcrumb />
      <span className="sr-only">{t("loading")}</span>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-80 rounded-4xl" />
    </main>
  )
}
