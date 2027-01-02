import { type IsoDate } from "@csk-hub/shared/core/dates"
import { Music2 } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useShortDate } from "@/features/org-structure"

/** The beginning of the member's CSK history, independent of the CV's annual sections. */
export function JoinedCskMilestone({ date }: { date: IsoDate }) {
  const t = useTranslations("MemberCv")
  const shortDate = useShortDate()

  return (
    <section className="mx-auto flex w-full max-w-sm flex-col items-center gap-2 rounded-4xl border border-primary/20 bg-primary/5 px-6 py-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20">
        <Music2 className="size-6" aria-hidden="true" />
      </span>
      <h2 className="font-heading text-xl font-semibold">{t("joinedCsk")}</h2>
      <time dateTime={date} className="text-sm text-muted-foreground tabular-nums">
        {shortDate(date)}
      </time>
    </section>
  )
}
