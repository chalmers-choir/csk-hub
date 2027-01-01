import type { MemberHistory } from "@csk-hub/api-client"
import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, positionCodeKey, singerLabel, yearLabel } from "@csk-hub/shared/core/org-structure"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useAssociationStatusLabel } from "@/features/members/association-status"
import { lastDayOf, useShortDate } from "@/features/org-structure"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { memberHistoryQuery } from "@/features/org-structure/queries"

type Kind = "joined" | "association" | "position" | "choir" | "group"

type Row = {
  key: string
  year: number
  /** Orders rows within a year. */
  date: IsoDate
  kind: Kind
  /** Empty for records named by their year, whose heading already dates them. */
  when: string
  title: string
  detail?: string
  current: boolean
}

/** One Voice held in one Section, which is what joining, transferring and leaving are about. */
type Stint = { key: string; choir: string; singsAs: string; start: IsoDate; end: IsoDate | null }

/** Whole months from one date to another, counted by calendar month. */
function monthsBetween(start: IsoDate, end: IsoDate) {
  const [startYear, startMonth] = start.split("-").map(Number)
  const [endYear, endMonth] = end.split("-").map(Number)
  return Math.max(0, (endYear - startYear) * 12 + (endMonth - startMonth))
}

/** A period's length as years and months, such as "2 yr 3 mo". */
export function useDuration() {
  const t = useTranslations("MemberCv.duration")
  return (start: IsoDate, end: IsoDate) => {
    const months = monthsBetween(start, end)
    const years = Math.floor(months / 12)
    const rest = months % 12
    if (years === 0) return t("months", { months: rest })
    return rest ? t("yearsMonths", { years, months: rest }) : t("years", { years })
  }
}

/** A month and year, such as "Aug 2017". */
export function useMonthYear() {
  const format = useFormatter()
  return (date: IsoDate) => format.dateTime(new Date(`${date}T12:00:00Z`), { month: "short", year: "numeric" })
}

/**
 * A member's history as a CV that every member may read: grouped by the organisational year each record began in,
 * newest first, with membership in CSK, then Positions, Choir events, and other Groups within a year.
 */
export function MemberCv({ memberId }: { memberId: string }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const rows = useCvRows(history)
  const order: Kind[] = ["joined", "association", "position", "choir", "group"]
  const years = [...new Set(rows.map(({ year }) => year))].sort((a, b) => b - a)
  return (
    <div className="flex flex-col gap-10">
      {years.map((year) => (
        <section key={year} aria-labelledby={`cv-${year}`}>
          <h2
            id={`cv-${year}`}
            className="mb-4 border-b pb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase"
          >
            {yearLabel(year)}
          </h2>
          <ol>
            {rows
              .filter((row) => row.year === year)
              .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.date.localeCompare(b.date))
              .map((row) => (
                <Entry key={row.key} row={row} />
              ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

function useCvRows(history: MemberHistory): Row[] {
  const t = useTranslations("MemberCv")
  const statusLabel = useAssociationStatusLabel()
  const positionLabels = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
  const shortDate = useShortDate()
  const duration = useDuration()
  const today = stockholmToday()
  const isCurrent = (start: IsoDate, end: IsoDate | null) => start <= today && (end === null || end > today)
  // Records without a year say when they began; a finished one says how long it lasted, a current one has its tag.
  const when = (year: number | null, start: IsoDate) => (year === null ? shortDate(start) : "")
  const lasted = (year: number | null, start: IsoDate, end: IsoDate | null) =>
    year === null && end !== null && end <= today ? t("lasted", { duration: duration(start, end) }) : undefined

  return [
    {
      key: "joined-csk",
      year: currentOrganisationYear(history.joinedAt),
      date: history.joinedAt,
      kind: "joined",
      when: shortDate(history.joinedAt),
      title: t("joinedCsk"),
      current: false
    },
    ...history.associationPeriods
      .filter(({ status, startDate }) => status !== "active" || startDate > history.joinedAt)
      .map(({ id, status, startDate, endDate }) => ({
        key: id,
        year: currentOrganisationYear(startDate),
        date: startDate,
        kind: "association" as const,
        when: shortDate(startDate),
        title: status === "former" ? t("leftCsk") : statusLabel(status),
        detail: lasted(null, startDate, endDate),
        current: endDate === null && status !== "former"
      })),
    ...choirEvents(history, today).map(({ event, stint, date, current }) => ({
      key: `${stint.key}:${event}`,
      year: currentOrganisationYear(date),
      date,
      kind: "choir" as const,
      when: shortDate(date),
      title:
        event === "left"
          ? t("left", { choir: stint.choir })
          : t(event === "transferred" ? "transferred" : "joined", { singsAs: stint.singsAs }),
      current
    })),
    ...history.appointments.map((appointment) => {
      const position = positionLabels(positionCodeKey(appointment.positionCode))
      const yearless = appointment.organisationYear === null
      return {
        key: appointment.id,
        year: appointment.organisationYear ?? currentOrganisationYear(appointment.startDate),
        date: appointment.startDate,
        kind: "position" as const,
        when: when(appointment.organisationYear, appointment.startDate),
        // A year's Position names its year's Group below it; one without a year names its Choir or Section in the title.
        title: yearless ? t("positionIn", { position, group: groupLabel(appointment.contextLabel) }) : position,
        detail: yearless
          ? lasted(null, appointment.startDate, appointment.endDate)
          : groupLabel(appointment.contextLabel),
        current: isCurrent(appointment.startDate, appointment.endDate)
      }
    }),
    ...history.memberships.map((membership) => ({
      key: membership.id,
      year: membership.organisationYear ?? currentOrganisationYear(membership.startDate),
      date: membership.startDate,
      kind: "group" as const,
      when: when(membership.organisationYear, membership.startDate),
      title: groupLabel(membership.label),
      detail:
        [membership.voice, lasted(membership.organisationYear, membership.startDate, membership.endDate)]
          .filter(Boolean)
          .join(" · ") || undefined,
      current: isCurrent(membership.startDate, membership.endDate)
    }))
  ]
}

type ChoirEvent = { event: "joined" | "transferred" | "left"; stint: Stint; date: IsoDate; current: boolean }

/**
 * Choir placements as the moments a singer remembers: joining a Section, transferring to another (within a Choir, or
 * to a Choir that begins the day the last one ends) and leaving.
 */
function choirEvents(history: MemberHistory, today: IsoDate): ChoirEvent[] {
  const stints: Stint[] = history.placements.flatMap((placement) => {
    const choir = history.choirs.find(({ id }) => id === placement.choirId)
    return placement.voices.map((voice) => ({
      key: `${placement.membershipId}:${voice.startDate}`,
      choir: choir?.name ?? "",
      singsAs: singerLabel(choir?.name ?? "", voice.voice),
      start: voice.startDate,
      end: voice.endDate ?? placement.endDate
    }))
  })
  stints.sort((a, b) => a.start.localeCompare(b.start))
  return stints.flatMap((stint): ChoirEvent[] => {
    const transferred = stints.some((other) => other !== stint && other.end === stint.start)
    const joined: ChoirEvent = {
      event: transferred ? "transferred" : "joined",
      stint,
      date: stint.start,
      current: stint.start <= today && (stint.end === null || stint.end > today)
    }
    const continued = stints.some((other) => other !== stint && other.start === stint.end)
    if (stint.end === null || stint.end > today || continued) return [joined]
    return [joined, { event: "left", stint, date: lastDayOf(stint.end), current: false }]
  })
}

/** One CV line: the date in a gutter, the entry beside it. */
function Entry({ row }: { row: Row }) {
  const t = useTranslations("MemberCv")
  return (
    <li className="grid grid-cols-[6.5rem_1fr] gap-4 py-2.5 sm:grid-cols-[9rem_1fr]">
      <span className="pt-0.5 text-sm text-muted-foreground tabular-nums">{row.when}</span>
      <span className="min-w-0">
        <span className="font-medium">{row.title}</span>
        {row.current ? (
          <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            {t("current")}
          </span>
        ) : null}
        {row.detail ? <span className="block text-sm text-muted-foreground">{row.detail}</span> : null}
      </span>
    </li>
  )
}
