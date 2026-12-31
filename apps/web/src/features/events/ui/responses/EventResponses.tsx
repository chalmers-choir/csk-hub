import { compareVoices } from "@csk-hub/shared/features/voice/model"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { eventResponsesQuery, type EventResponsesView } from "../../queries"

/** Answers are read independently of the Event editor. */
export function EventResponsesDialog({ eventId }: { eventId: string }) {
  const t = useTranslations("Events.responses")
  const [open, setOpen] = useState(false)
  const query = useQuery({ ...eventResponsesQuery(eventId), enabled: open })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>{t("title")}</DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          {query.data && !query.isError ? (
            <DialogDescription>
              {t("counts", { ...query.data.counts, notAnswered: query.data.notAnswered.length })}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {query.isError ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {t("loadFailed")}
          </p>
        ) : query.data ? (
          <EventResponses view={query.data} />
        ) : (
          <div className="flex flex-col gap-5" aria-busy="true">
            <span className="sr-only">{t("loading")}</span>
            {[0, 1].map((group) => (
              <div key={group} className="flex flex-col gap-3">
                <Skeleton className="h-5 w-24" />
                {[0, 1].map((row) => (
                  <div key={row} className="flex flex-col gap-1.5 pl-5">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Read-only details; the server controls whether sensitive fields are available. */
function EventResponses({ view }: { view: EventResponsesView }) {
  const t = useTranslations("Events.responses")
  const answers = useTranslations("Events.answers")
  if (view.groupByVoice) return <ResponsesByVoice view={view} />

  return (
    <div className="flex flex-col gap-5">
      {(["Yes", "No", "Maybe"] as const).map((answer) => {
        const responses = view.responses.filter((response) => response.answer === answer)
        if (!responses.length) return null
        return (
          <section key={answer} className="flex flex-col gap-2">
            <h3 className="font-medium">{`${answers(answer)} (${responses.length})`}</h3>
            <ul className="list-disc space-y-3 pl-5">
              {responses.map((response, index) => (
                <li key={response.userId ?? `erased-${index}`}>
                  <ResponseDetail response={response} includesPrivateDetails={view.includesPrivateDetails} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {view.responses.length === 0 ? <p className="text-sm text-muted-foreground">{t("none")}</p> : null}
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">{t("notAnsweredTitle", { count: view.notAnswered.length })}</h3>
        {view.notAnswered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("everyoneAnswered")}</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5">
            {view.notAnswered.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

type Response = EventResponsesView["responses"][number]

function ResponseDetail({
  response,
  includesPrivateDetails,
  showAnswer = false
}: {
  response: Response
  includesPrivateDetails: boolean
  showAnswer?: boolean
}) {
  const t = useTranslations("Events.responses")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="font-medium break-words">{response.name ?? t("erased")}</span>
        {showAnswer ? <Badge variant="secondary">{answers(response.answer)}</Badge> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <time dateTime={response.respondedAt.toISOString()}>
          {format.dateTime(response.respondedAt, { dateStyle: "medium", timeStyle: "short" })}
        </time>
        {response.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
      </div>
      {includesPrivateDetails && (response.reasonLabel || response.reasonText) ? (
        <p className="break-words text-sm">{`${t("reason")}: ${response.reasonLabel ?? response.reasonText}`}</p>
      ) : null}
      {includesPrivateDetails && response.comment ? (
        <p className="break-words text-sm">{`${t("comment")}: ${response.comment}`}</p>
      ) : null}
    </>
  )
}

/** For a choir rehearsal, voice is the primary grouping, with each person's answer still shown. */
function ResponsesByVoice({ view }: { view: EventResponsesView }) {
  const t = useTranslations("Events.responses")
  const respond = useTranslations("Events.respond")
  const voices = [
    ...new Set([...view.responses.map(({ voice }) => voice), ...view.notAnswered.map(({ voice }) => voice)])
  ].sort((a, b) => (a === null ? 1 : b === null ? -1 : compareVoices(a, b)))
  return (
    <div className="flex flex-col gap-5">
      {voices.map((voice) => {
        const responses = view.responses.filter((response) => response.voice === voice)
        const unanswered = view.notAnswered.filter((member) => member.voice === voice)
        return (
          <section key={voice ?? "unassigned"} className="flex flex-col gap-2">
            <h3 className="font-semibold">
              {`${voice ?? t("voiceNotRecorded")} (${responses.length + unanswered.length})`}
            </h3>
            <ul className="list-disc space-y-2 pl-5">
              {responses.map((response, index) => (
                <li key={response.userId ?? `erased-${index}`}>
                  <ResponseDetail response={response} includesPrivateDetails={view.includesPrivateDetails} showAnswer />
                </li>
              ))}
              {unanswered.map(({ id, name }) => (
                <li key={id}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{name}</span>
                    <Badge variant="outline">{respond("notAnsweredYet")}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {voices.length === 0 ? <p className="text-sm text-muted-foreground">{t("none")}</p> : null}
    </div>
  )
}
