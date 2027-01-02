import { CalendarIcon } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { de, enGB, sv } from "react-day-picker/locale"
import { Button } from "@/shared/ui/base/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { useUiLabels, useUiLocale } from "@/shared/ui/UiLabelsProvider"
import { cn } from "@/shared/utils"

type CalendarComponent = typeof import("@/shared/ui/base/calendar").DatePickerCalendar

// Keep the calendar off pages without a DatePicker, and share the first import across every mounted picker.
let calendarPromise: Promise<CalendarComponent> | undefined
let loadedCalendar: CalendarComponent | undefined

function loadCalendar() {
  return (calendarPromise ??= import("@/shared/ui/base/calendar").then(
    ({ DatePickerCalendar }) => (loadedCalendar = DatePickerCalendar),
    (error: unknown) => {
      calendarPromise = undefined
      throw error
    }
  ))
}

function useCalendar(open: boolean) {
  const [Calendar, setCalendar] = useState(() => loadedCalendar)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (Calendar) return
    let active = true
    loadCalendar().then(
      (component) => {
        if (active) setCalendar(() => component)
      },
      () => {
        if (active) setFailed(true)
      }
    )
    return () => {
      active = false
    }
  }, [Calendar, open, attempt])
  return {
    Calendar,
    failed,
    retry: () => {
      setFailed(false)
      setAttempt((previous) => previous + 1)
    }
  }
}

/** Reserve the calendar's actual month grid rather than briefly opening an empty popup. */
function CalendarLoading({ month }: { month: Date }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  const rows = Math.ceil((((first.getDay() + 6) % 7) + last.getDate()) / 7)
  return (
    <div data-slot="calendar-loading" aria-busy="true" className="w-62 p-3">
      <div className="mb-4 flex h-8 items-center justify-between">
        <Skeleton className="size-6 rounded-full motion-reduce:animate-none" />
        <Skeleton className="h-6 w-24 motion-reduce:animate-none" />
        <Skeleton className="size-6 rounded-full motion-reduce:animate-none" />
      </div>
      <div className="grid grid-cols-7 justify-items-center gap-y-2">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-4 w-4 motion-reduce:animate-none" />
        ))}
        {Array.from({ length: rows * 7 }, (_, index) => (
          <Skeleton key={index + 7} className="size-8 rounded-full motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  )
}

// Calendar month and weekday names; every one of these starts the week on Monday.
const CALENDAR_LOCALES: Record<string, typeof enGB> = { en: enGB, sv, de }

const pad = (value: number) => String(value).padStart(2, "0")

function toLocalDate(value: string | undefined) {
  if (!value) return undefined
  const [year, month, day] = value.split("-").map(Number) as [number, number, number]
  return new Date(year, month - 1, day)
}

function toIsoDate(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

type DatePickerProps = {
  id?: string
  /** `YYYY-MM-DD`, or `""` for none. */
  value: string
  onValueChange: (value: string) => void
  "aria-labelledby"?: string
  invalid?: boolean
  /** Offers Clear, which reports `""`. */
  clearable?: boolean
  min?: string
  /** `YYYY-MM-DD`. */
  max?: string
  /** The month shown while there is no value; otherwise `min`'s month, or this month. */
  defaultMonth?: string
  className?: string
}

/**
 * A button showing the date, which opens a calendar in the app's locale. The same in every
 * browser, unlike `<input type="date">`. It does not submit anything by itself.
 */
export function DatePicker({
  id,
  value,
  onValueChange,
  "aria-labelledby": labelledBy,
  invalid,
  clearable,
  min,
  max,
  defaultMonth,
  className
}: DatePickerProps) {
  const labels = useUiLabels()
  const locale = useUiLocale()
  const valueId = useId()
  const [open, setOpen] = useState(false)
  const { Calendar, failed, retry } = useCalendar(open)
  const selected = toLocalDate(value)
  const firstAllowed = toLocalDate(min)
  const lastAllowed = toLocalDate(max)
  const month = selected ?? toLocalDate(defaultMonth) ?? firstAllowed ?? new Date()
  const shown = value
    ? new Intl.DateTimeFormat(locale, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC"
      }).format(new Date(`${value}T00:00Z`))
    : labels.pickDate

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        aria-labelledby={labelledBy ? `${labelledBy} ${valueId}` : undefined}
        aria-invalid={invalid}
        className={cn(
          "flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-3xl border border-transparent bg-input/50 px-3 text-sm whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className
        )}
      >
        <CalendarIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span id={valueId} className={cn("truncate", !value && "text-muted-foreground")}>
          {shown}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto gap-0 p-0">
        {Calendar ? (
          <Calendar
            mode="single"
            locale={CALENDAR_LOCALES[locale] ?? enGB}
            selected={selected}
            defaultMonth={month}
            startMonth={firstAllowed}
            endMonth={lastAllowed}
            disabled={[
              ...(firstAllowed ? [{ before: firstAllowed }] : []),
              ...(lastAllowed ? [{ after: lastAllowed }] : [])
            ]}
            onSelect={(day) => {
              if (!day) return
              onValueChange(toIsoDate(day))
              setOpen(false)
            }}
          />
        ) : failed ? (
          <div className="flex min-h-32 w-62 items-center justify-center p-3">
            <Button type="button" variant="outline" onClick={retry}>
              {labels.retryLoadMore}
            </Button>
          </div>
        ) : (
          <CalendarLoading month={month} />
        )}
        {clearable && value ? (
          <div className="flex justify-end px-3 pb-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onValueChange("")
                setOpen(false)
              }}
            >
              {labels.clearDate}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
