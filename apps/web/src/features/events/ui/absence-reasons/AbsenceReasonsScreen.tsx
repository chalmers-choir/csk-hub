import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card } from "@/shared/ui/base/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/shared/ui/base/collapsible"
import { EventSettingsListSkeleton } from "../EventSettingsListSkeleton"
import { type AbsenceReasonRow, absenceReasonsQuery } from "../../queries"
import {
  ArchiveAbsenceReasonDialog,
  CreateAbsenceReasonDialog,
  RenameAbsenceReasonDialog
} from "./AbsenceReasonDialogs"

/** Archived reasons stay on their Responses but are not offered. */
export function AbsenceReasonsScreen() {
  const { data: reasons } = useSuspenseQuery(absenceReasonsQuery)
  const t = useTranslations("Events.absenceReasons")
  const active = reasons.filter((reason) => reason.active)
  const archived = reasons.filter((reason) => !reason.active)

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
          </div>
          <CreateAbsenceReasonDialog />
        </div>
      </div>

      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <ReasonList reasons={active} />
      )}

      <Collapsible>
        <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" />}>
          {t("showArchived", { count: archived.length })}
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2">
          {archived.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noneArchived")}</p>
          ) : (
            <ReasonList reasons={archived} />
          )}
        </CollapsibleContent>
      </Collapsible>
    </main>
  )
}

function ReasonList({ reasons }: { reasons: AbsenceReasonRow[] }) {
  const t = useTranslations("Events.absenceReasons")
  return (
    <Card className="gap-0 divide-y py-0">
      {reasons.map((reason) => (
        <div key={reason.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium break-words">{reason.label}</span>
              {reason.active ? null : <Badge variant="secondary">{t("archivedBadge")}</Badge>}
            </div>
            <span className="text-sm text-muted-foreground">{t("responseCount", { count: reason.responseCount })}</span>
          </div>
          {reason.active ? (
            <div className="flex gap-1">
              <RenameAbsenceReasonDialog reason={reason} />
              <ArchiveAbsenceReasonDialog reason={reason} />
            </div>
          ) : null}
        </div>
      ))}
    </Card>
  )
}

export function AbsenceReasonsScreenSkeleton() {
  const t = useTranslations("Events.absenceReasons")
  return <EventSettingsListSkeleton title={t("title")} description={t("description")} />
}
