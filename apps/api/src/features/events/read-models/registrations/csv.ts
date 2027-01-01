import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { localizedQuestions } from "@csk-hub/shared/features/events/standard-questions"
import type { EventRegistrationsView } from "./query"

const LABELS: Record<Locale, { name: string; yes: string; no: string }> = {
  en: { name: "Name", yes: "Yes", no: "No" },
  sv: { name: "Namn", yes: "Ja", no: "Nej" },
  de: { name: "Name", yes: "Ja", no: "Nein" }
}

/**
 * One row per confirmed Registration, an erased User's left out: the name, then one column per question in the form's order.
 * Every cell is quoted, and one a spreadsheet would read as a formula is prefixed with `'`.
 */
export function registrationsCsv(view: EventRegistrationsView, locale: Locale) {
  const labels = LABELS[locale]
  const questions = localizedQuestions(view.questions, locale)
  const header = [labels.name, ...questions.map(({ label }) => label)]
  const rows = view.confirmed.flatMap((registration) =>
    registration.userId === null
      ? []
      : [
          [
            registration.name ?? "",
            ...questions.map((question) => {
              const answer = registration.answers.find(({ questionId }) => questionId === question.id)
              if (!answer) return ""
              if (question.kind === "Text") return answer.text ?? ""
              if (question.kind === "Checkbox") return answer.checked ? labels.yes : labels.no
              return question.options
                .filter(({ id }) => answer.optionIds.includes(id))
                .map(({ label }) => label)
                .join("; ")
            })
          ]
        ]
  )
  // The byte order mark tells spreadsheet software the file is UTF-8, so å, ä and ö survive.
  return `\uFEFF${[header, ...rows].map((cells) => `${cells.map(csvCell).join(",")}\r\n`).join("")}`
}

function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}
