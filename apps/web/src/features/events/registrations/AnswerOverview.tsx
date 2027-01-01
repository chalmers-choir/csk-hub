import { answerParts } from "@csk-hub/shared/features/events/standard-questions"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useTranslations } from "@/core/i18n/translations"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/shared/ui/base/accordion"
import type { EventRegistrations as Roster } from "../queries"
import { tallyAnswers } from "./answer-tally"

/** How many gave each answer, for ordering food and the like. Each count opens to the names behind it. */
export function AnswerOverview({ roster }: { roster: Roster }) {
  const t = useTranslations("Events.registrations")
  const own = useTranslations("Events.registration")
  const locale = useLocale()
  // An erased User no longer takes a place, so needs no food either.
  const attending = roster.confirmed.filter(({ userId }) => userId !== null)

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t("answersExplanation")}</p>
      {roster.questions.map((question) => {
        const { answers, unanswered } = tallyAnswers(question, attending, { yes: own("yes"), no: own("no") }, locale)
        const blank = answerParts(question.topic, locale)?.blank ?? own("unanswered")
        const rows = [...answers, { key: "unanswered", label: blank, registrations: unanswered }]
        return (
          <section key={question.id} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{question.label}</h3>
            <Accordion>
              {rows.map(({ key, label, registrations }) =>
                key === "unanswered" && registrations.length === 0 ? null : (
                  <AccordionItem key={key} value={key} disabled={registrations.length === 0}>
                    <AccordionTrigger className="items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1 break-words">{label}</span>
                      <span className="tabular-nums">{registrations.length}</span>
                    </AccordionTrigger>
                    <AccordionContent>
                      <ul className="flex flex-col gap-1">
                        {registrations.map(({ id, name }) => (
                          <li key={id}>{name}</li>
                        ))}
                      </ul>
                    </AccordionContent>
                  </AccordionItem>
                )
              )}
            </Accordion>
          </section>
        )
      })}
    </div>
  )
}
