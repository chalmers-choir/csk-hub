import type { IsoDate } from "@csk-hub/shared/core/dates"
import { motion } from "motion/react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { springs } from "@/shared/ui/motion"

export type PreviewDate = { date: IsoDate; taken: boolean }

const dateList = { shown: { transition: { staggerChildren: 0.03 } } } as const

const dateItem = {
  hidden: { opacity: 0, y: 8, scale: 0.96 },
  shown: { opacity: 1, y: 0, scale: 1, transition: springs.settle }
} as const

/** The dates of the term, each to keep or leave out. A date already taken starts unticked. */
export function PreviewDates({
  dates,
  ticked,
  onToggle
}: {
  dates: PreviewDate[]
  ticked: Set<IsoDate>
  onToggle: (date: IsoDate, on: boolean) => void
}) {
  const t = useTranslations("Events.schedule.generator")
  const format = useFormatter()

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="font-medium">{t("datesHeading")}</legend>
      <p className="text-sm text-muted-foreground">{t("datesHelp")}</p>
      <motion.ul className="grid gap-2 sm:grid-cols-2" variants={dateList} initial="hidden" animate="shown">
        {dates.map(({ date, taken }) => (
          <motion.li key={date} variants={dateItem}>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={ticked.has(date)} onCheckedChange={(on) => onToggle(date, on)} />
              <span>{format.dateTime(noon(date), { dateStyle: "full" })}</span>
              {taken ? <Badge variant="outline">{t("taken")}</Badge> : null}
            </label>
          </motion.li>
        ))}
      </motion.ul>
    </fieldset>
  )
}

/** A date as a wall-clock-free instant: noon UTC is the same calendar day in Stockholm. */
export function noon(date: IsoDate) {
  return new Date(`${date}T12:00:00Z`)
}
