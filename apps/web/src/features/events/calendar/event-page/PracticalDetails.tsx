import { Wallet } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import type { EventPage } from "../../queries"
import { Information } from "./Information"

export function PracticalDetails({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  return (
    <section className="flex flex-col gap-3" aria-labelledby="event-practical-details">
      <h2 id="event-practical-details" className="px-1 font-heading text-lg font-semibold">
        {t("practical")}
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {page.costInfo ? (
          <div className="rounded-2xl border bg-card p-4 text-sm">
            <Information icon={Wallet}>
              <p className="text-xs font-medium text-muted-foreground">{t("cost")}</p>
              <p className="font-medium whitespace-pre-line">{page.costInfo}</p>
            </Information>
          </div>
        ) : null}
        {page.details.map(({ label, value }, index) => (
          <div key={index} className="min-w-0 rounded-2xl border bg-card p-4 text-sm">
            <p className="text-xs font-medium text-muted-foreground break-words">{label}</p>
            <p className="mt-1 font-medium whitespace-pre-line break-words">{value}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
