import { compareVoices } from "@csk-hub/shared/features/voice/model"
import { useTranslations } from "@/core/i18n/translations"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import type { PageResponses } from "./ResponseRow"

type Summary = NonNullable<PageResponses["summary"]>

/** Attending members only; managers open Responses separately in the page actions. */
export function ResponseSummary({ summary }: { summary: Summary }) {
  const t = useTranslations("Events.respond")
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{`${t("title")} (${summary.attending.length})`}</CardTitle>
      </CardHeader>
      <CardContent>
        {summary.attending.length ? (
          <AttendingMembers summary={summary} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("nobody")}</p>
        )}
      </CardContent>
    </Card>
  )
}

function AttendingMembers({ summary }: { summary: Summary }) {
  const t = useTranslations("Events.responses")
  const list = (members: typeof summary.attending) => (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {members.map(({ name }, index) => (
        <li key={index}>{name}</li>
      ))}
    </ul>
  )
  if (!summary.groupByVoice) return list(summary.attending)
  const voices = [...new Set(summary.attending.map(({ voice }) => voice))].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : compareVoices(a, b)
  )
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {voices.map((voice) => {
        const members = summary.attending.filter((member) => member.voice === voice)
        return (
          <section key={voice ?? "unassigned"} className="space-y-1">
            <h3 className="text-sm font-semibold">{`${voice ?? t("voiceNotRecorded")} (${members.length})`}</h3>
            {list(members)}
          </section>
        )
      })}
    </div>
  )
}
