import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Download, ListChecks } from "lucide-react"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { Badge } from "@/shared/ui/base/badge"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { promoteRegistrationMutation } from "../mutations"
import { eventRegistrationsQuery, type EventRegistrations as Roster } from "../queries"
import { EventCommandDialog } from "../EventCommandDialog"
import { useAnswerText } from "./use-answer-text"

export function EventRegistrationsDialog({ eventId, secondary }: { eventId: string; secondary: boolean }) {
  const t = useTranslations("Events.registrations")
  const [open, setOpen] = useState(false)
  const query = useQuery({ ...eventRegistrationsQuery(eventId), enabled: open })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant={secondary ? "outline" : "default"} size="sm" />}>
        <ListChecks aria-hidden="true" />
        {t("title")}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        {query.isError ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {t("loadFailed")}
          </p>
        ) : query.data ? (
          <EventRegistrations eventId={eventId} roster={query.data} />
        ) : (
          <EventRegistrationsSkeleton />
        )}
      </DialogContent>
    </Dialog>
  )
}

type Entry = Roster["confirmed"][number]

/**
 * The roster for the Event's managers: who holds a place, who waits and in what order, and who
 * withdrew, with every answer. Read-only apart from promoting the next in line, so a cancelled
 * Event keeps showing it.
 */
function EventRegistrations({ eventId, roster }: { eventId: string; roster: Roster }) {
  const t = useTranslations("Events.registrations")
  const locale = useLocale()
  const next = roster.waitlisted.find(({ queuePosition }) => queuePosition === 1)

  return (
    <div className="flex flex-col gap-3">
      <DialogDescription>
        {t("counts", {
          confirmed: roster.confirmed.length,
          capacity: roster.capacity ?? 0,
          limited: roster.capacity === null ? "no" : "yes",
          waitlisted: roster.waitlisted.length,
          withdrawn: roster.withdrawn.length
        })}
      </DialogDescription>
      <div className="flex flex-col gap-6">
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
      </div>
    </div>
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
            {rows.map((row) => (
              <TableRow key={row.id}>
                {numbered ? <TableCell>{row.queuePosition ?? t("notEligible")}</TableCell> : null}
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

function EventRegistrationsSkeleton() {
  return <Skeleton className="h-48 w-full rounded-xl" />
}
