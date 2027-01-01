import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/shared/ui/base/accordion"
import { Badge } from "@/shared/ui/base/badge"
import type { EventRegistrations as Roster } from "../queries"
import { AnswerList } from "./AnswerList"

/** A list of names, each opening to that person's answers and when they signed up or withdrew. */
export function RosterSection({
  title,
  questions,
  registrations
}: {
  title: string
  questions: Roster["questions"]
  registrations: Roster["confirmed"]
}) {
  const t = useTranslations("Events.registrations")
  const format = useFormatter()

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {registrations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <Accordion>
          {registrations.map(
            ({ id, name, status, queuePosition, answers, registeredAt, withdrawnAt, withdrawnAfterDeadline }) => (
              <AccordionItem key={id} value={id}>
                <AccordionTrigger className="items-center gap-3 px-4 py-3">
                  <span className="min-w-0 break-words">{name ?? t("erased")}</span>
                  {queuePosition === null ? null : <Badge variant="outline">{queuePosition}</Badge>}
                  {withdrawnAfterDeadline ? <Badge variant="destructive">{t("afterDeadline")}</Badge> : null}
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-3">
                  {status === "Waitlisted" && queuePosition === null ? <p>{t("notEligible")}</p> : null}
                  <AnswerList questions={questions} answers={answers} />
                  <p className="text-muted-foreground">
                    {t(withdrawnAt ? "withdrawnAt" : "registeredAt", {
                      date: format.dateTime(withdrawnAt ?? registeredAt, { dateStyle: "medium", timeStyle: "short" })
                    })}
                  </p>
                </AccordionContent>
              </AccordionItem>
            )
          )}
        </Accordion>
      )}
    </section>
  )
}
