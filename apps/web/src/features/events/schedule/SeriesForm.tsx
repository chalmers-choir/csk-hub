import type { IsoDate } from "@csk-hub/shared/core/dates"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { FieldError } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import type { EventCommandError } from "../command-state"
import { useEventErrorMessage } from "../errors"
import { createRehearsalSeriesMutation, previewRehearsalSeriesMutation } from "../mutations"
import { type PreviewDate, PreviewDates } from "./PreviewDates"
import { type GeneratorProps, SeriesFields, type SeriesPlan } from "./SeriesFields"

/** The dates are worked out from these, so changing one makes a preview outdated. */
const DATES_COME_FROM = ["choirGroupId", "weekday", "firstDay", "lastDay"] as const

export function SeriesForm({ choirs, locations, today, onCreated }: GeneratorProps & { onCreated: () => void }) {
  const t = useTranslations("Events.schedule.generator")
  const errorMessage = useEventErrorMessage()
  const previewSeries = useMutation(previewRehearsalSeriesMutation)
  const createSeries = useMutation(createRehearsalSeriesMutation)
  const pending = previewSeries.isPending || createSeries.isPending

  const [plan, setPlan] = useState<SeriesPlan>({
    choirGroupId: "",
    weekday: 1,
    firstDay: "",
    lastDay: "",
    startTime: "18:00",
    endTime: "21:00",
    locationId: "",
    title: t("defaultTitle")
  })
  const [seriesName, setSeriesName] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewDate[] | null>(null)
  const [ticked, setTicked] = useState<Set<IsoDate>>(new Set())
  const [error, setError] = useState<EventCommandError | null>(null)

  const termDate = plan.firstDay || today
  const defaultName = t("seriesNameDefault", {
    choir: choirs.find(({ id }) => id === plan.choirGroupId)?.name ?? "",
    term: Number(termDate.slice(5, 7)) >= 7 ? "autumn" : "spring",
    year: termDate.slice(0, 4)
  })
  // The name follows the Choir and term until it is edited by hand.
  const name = seriesName ?? defaultName

  function change(values: Partial<SeriesPlan>) {
    setPlan((current) => ({ ...current, ...values }))

    // A preview of the old dates no longer holds, nor does one still on its way.
    if (DATES_COME_FROM.some((field) => field in values)) {
      previewSeries.reset()
      setPreview(null)
      setError(null)
    }
  }

  const canPreview = plan.choirGroupId && plan.firstDay && plan.lastDay

  function showPreview() {
    const { choirGroupId, weekday, firstDay, lastDay } = plan
    setError(null)
    previewSeries.mutate(
      { choirGroupId, weekday, firstDay, lastDay },
      {
        onSuccess: ({ dates }) => {
          setPreview(dates)
          setTicked(new Set(dates.filter(({ taken }) => !taken).map(({ date }) => date)))
        },
        onError: (failure) => setError(failure.kind)
      }
    )
  }

  function create() {
    const { choirGroupId, title, startTime, endTime, locationId } = plan
    setError(null)
    createSeries.mutate(
      { name, choirGroupId, title, dates: [...ticked], startTime, endTime, locationId: locationId || null },
      {
        onSuccess: () => {
          toast.add({ type: "success", title: t("created") })
          onCreated()
        },
        onError: (failure) => setError(failure.kind)
      }
    )
  }

  function toggle(date: IsoDate, on: boolean) {
    const next = new Set(ticked)
    if (on) next.add(date)
    else next.delete(date)
    setTicked(next)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("heading")}</CardTitle>
        <CardDescription>{t("intro")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SeriesFields choirs={choirs} locations={locations} today={today} plan={plan} onChange={change}>
          <InputField
            label={t("seriesName")}
            name="seriesName"
            value={name}
            onChange={(event) => setSeriesName(event.target.value)}
          />
        </SeriesFields>

        {preview ? <PreviewDates dates={preview} ticked={ticked} onToggle={toggle} /> : null}

        {error ? <FieldError>{errorMessage(error)}</FieldError> : null}

        <div className="flex flex-wrap gap-2">
          {preview ? (
            <>
              <Button type="button" onClick={create} disabled={pending || ticked.size === 0}>
                {pending ? t("creating") : t("create", { count: ticked.size })}
              </Button>
              <Button type="button" variant="outline" onClick={() => setPreview(null)} disabled={pending}>
                {t("change")}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={showPreview} disabled={pending || !canPreview}>
              {pending ? t("previewing") : t("preview")}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
