import { localizedQuestions } from "@csk-hub/shared/features/events/standard-questions"
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Download, ListChecks } from "lucide-react"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useTranslations } from "@/core/i18n/translations"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/base/tabs"
import { promoteRegistrationMutation } from "../mutations"
import { eventRegistrationsQuery, type EventRegistrations as Roster } from "../queries"
import { EventCommandDialog } from "../EventCommandDialog"
import { AnswerOverview } from "./AnswerOverview"
import { RosterSection } from "./RosterSection"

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
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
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

/**
 * The roster for the Event's managers: who holds a place, who waits and in what order, and who
 * withdrew, and how many gave each answer. Read-only apart from promoting the next in line and taking people off, so a cancelled
 * Event keeps showing it.
 */
function EventRegistrations({ eventId, roster }: { eventId: string; roster: Roster }) {
  const t = useTranslations("Events.registrations")
  const locale = useLocale()
  const shown = {
    ...roster,
    questions: localizedQuestions(roster.questions, locale),
    confirmed: roster.confirmed.toSorted((a, b) => (a.name ?? t("erased")).localeCompare(b.name ?? t("erased"), "sv"))
  }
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
        {roster.questions.length === 0 ? (
          <People eventId={eventId} roster={shown} />
        ) : (
          <Tabs defaultValue="people" className="gap-4">
            <TabsList>
              <TabsTrigger value="people">{t("people")}</TabsTrigger>
              <TabsTrigger value="answers">{t("answers")}</TabsTrigger>
            </TabsList>
            <TabsContent value="people">
              <People eventId={eventId} roster={shown} />
            </TabsContent>
            <TabsContent value="answers">
              <AnswerOverview roster={shown} />
            </TabsContent>
          </Tabs>
        )}
      </div>
    </div>
  )
}

function People({ eventId, roster }: { eventId: string; roster: Roster }) {
  const t = useTranslations("Events.registrations")
  const { questions, confirmed, waitlisted, withdrawn } = roster
  const removableFrom = roster.canRemove ? eventId : undefined
  return (
    <div className="flex flex-col gap-6">
      <RosterSection
        title={t("confirmedTitle", { count: confirmed.length })}
        questions={questions}
        registrations={confirmed}
        removableFrom={removableFrom}
      />
      <RosterSection
        title={t("waitlistedTitle", { count: waitlisted.length })}
        questions={questions}
        registrations={waitlisted}
        removableFrom={removableFrom}
      />
      <RosterSection
        title={t("withdrawnTitle", { count: withdrawn.length })}
        questions={questions}
        registrations={withdrawn}
      />
    </div>
  )
}

function EventRegistrationsSkeleton() {
  return <Skeleton className="h-48 w-full rounded-xl" />
}
