import { useSuspenseQuery } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { promoteRegistrationMutation } from "../../mutations"
import { eventRegistrationsQuery, type EventRegistrations as Roster } from "../../queries"
import { EventCommandDialog } from "../EventCommandDialog"
import { useAnswerText } from "./answers"

type Entry = Roster["confirmed"][number]

/**
 * The roster for the Event's managers: who holds a place, who waits and in what order, and who
 * withdrew, with every answer. Read-only apart from promoting the next in line, so a cancelled
 * Event keeps showing it.
 */
export function EventRegistrations({ eventId }: { eventId: string }) {
  const { data: roster } = useSuspenseQuery(eventRegistrationsQuery(eventId))
  const t = useTranslations("Events.registrations")
  const locale = useLocale()
  const next = roster.waitlisted[0]

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>
          {t("counts", {
            confirmed: roster.confirmed.length,
            capacity: roster.capacity ?? 0,
            limited: roster.capacity === null ? "no" : "yes",
            waitlisted: roster.waitlisted.length,
            withdrawn: roster.withdrawn.length
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-2">
          {/* A plain download: the browser saves the API's CSV under its own file name. */}
          <a
            href={`/api/v1/events/${encodeURIComponent(eventId)}/registrations/export?locale=${locale}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
            download
          >
            <Download aria-hidden="true" />
            {t("download")}
          </a>
          {roster.canPromote && next ? (
            <EventCommandDialog
              trigger={
                <Button type="button" size="sm">
                  {t("promote")}
                </Button>
              }
              title={t("promoteTitle", { name: next.name ?? t("erased") })}
              description={t("promoteExplanation")}
              defaultValues={{ eventId, registrationId: next.id }}
              mutation={promoteRegistrationMutation}
              submitLabel={t("promote")}
              successMessage={t("promoted")}
            />
          ) : null}
        </div>
        <RosterSection
          title={t("confirmedTitle", { count: roster.confirmed.length })}
          roster={roster}
          rows={roster.confirmed}
        />
        <RosterSection
          title={t("waitlistedTitle", { count: roster.waitlisted.length })}
          roster={roster}
          rows={roster.waitlisted}
          numbered
        />
        <RosterSection
          title={t("withdrawnTitle", { count: roster.withdrawn.length })}
          roster={roster}
          rows={roster.withdrawn}
          withdrawn
        />
      </CardContent>
    </Card>
  )
}

function RosterSection({
  title,
  roster,
  rows,
  numbered = false,
  withdrawn = false
}: {
  title: string
  roster: Roster
  rows: Entry[]
  /** The queue's order, first in line first. */
  numbered?: boolean
  withdrawn?: boolean
}) {
  const t = useTranslations("Events.registrations")
  const format = useFormatter()
  const answerText = useAnswerText()
  const when = (date: Date) => format.dateTime(date, { dateStyle: "medium", timeStyle: "short" })

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {numbered ? <TableHead>{t("position")}</TableHead> : null}
              <TableHead>{t("member")}</TableHead>
              {roster.questions.map((question) => (
                <TableHead key={question.id}>{question.label}</TableHead>
              ))}
              <TableHead>{withdrawn ? t("withdrawnAt") : t("registeredAt")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={row.id}>
                {numbered ? <TableCell>{index + 1}</TableCell> : null}
                <TableCell className="font-medium">{row.name ?? t("erased")}</TableCell>
                {roster.questions.map((question) => (
                  <TableCell key={question.id} className="whitespace-normal">
                    {answerText(question, row.answers)}
                  </TableCell>
                ))}
                <TableCell>
                  <span className="flex flex-wrap items-center gap-2">
                    {withdrawn && row.withdrawnAt ? when(row.withdrawnAt) : when(row.registeredAt)}
                    {row.withdrawnAfterDeadline ? <Badge variant="destructive">{t("afterDeadline")}</Badge> : null}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

export function EventRegistrationsSkeleton() {
  return <Skeleton className="h-48 w-full rounded-xl" />
}
