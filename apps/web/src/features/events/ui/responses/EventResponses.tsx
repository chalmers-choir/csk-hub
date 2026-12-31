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
          <p className="text-sm text-muted-foreground" aria-busy="true">
            {t("loading")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Read-only details; the server controls whether sensitive fields are available. */
function EventResponses({ view }: { view: EventResponsesView }) {
  const t = useTranslations("Events.responses")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()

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
                  <span className="font-medium">{response.name ?? t("erased")}</span>
                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2">
                    <time dateTime={response.respondedAt.toISOString()}>
                      {format.dateTime(response.respondedAt, { dateStyle: "medium", timeStyle: "short" })}
                    </time>
                    {response.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
                  </div>
                  {view.includesPrivateDetails && (response.reasonLabel || response.reasonText) ? (
                    <p className="break-words text-sm">
                      {`${t("reason")}: ${response.reasonLabel ?? response.reasonText}`}
                    </p>
                  ) : null}
                  {view.includesPrivateDetails && response.comment ? (
                    <p className="break-words text-sm">{`${t("comment")}: ${response.comment}`}</p>
                  ) : null}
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
