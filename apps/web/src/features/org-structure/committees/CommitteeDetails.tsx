import { GROUP_POLICIES, GroupType, isNamedCommittee, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import type { CommitteeOverview, ErasedPeriod, PositionSlot } from "@csk-hub/shared/features/org-structure/model"
import { yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { Link, linkOptions } from "@tanstack/react-router"
import { ChevronLeftIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { cn } from "@/shared/utils"
import { boardLink, committeeLink } from "../command-state"
import { ErasedPerson } from "../ErasedPerson"
import { SlotRow } from "../positions/SlotRow"
import type { CommitteesRoster } from "../queries"
import { YearBanner, YearStepper } from "../YearStepper"
import { ChoirCoverage, RecruitmentRoster, Roster } from "./CommitteeRoster"
import { GroupNameActions } from "./GroupNameDialogs"
import { AddMembersDialog } from "./MemberDialogs"

type CommitteeProps = { roster: CommitteesRoster; committee: CommitteeOverview; name: string }

/** One committee: its Positions, and everyone in it. */
export function CommitteeDetails({ className, ...props }: CommitteeProps & { className?: string }) {
  const { roster, committee } = props
  const { year, today, setUp } = roster
  const t = useTranslations("OrgAdmin.committees")
  const isAnnual = committee.organisationYear !== null

  return (
    <div className={cn("flex min-w-0 flex-col gap-5", className)}>
      <Link
        to="/admin/committees"
        search={{ year }}
        activeOptions={{ exact: true }}
        className="flex items-center gap-1 text-sm text-muted-foreground md:hidden"
      >
        <ChevronLeftIcon className="size-4" aria-hidden="true" />
        {t("all")}
      </Link>
      <CommitteeHeading {...props} />
      {isAnnual ? <YearBanner year={year} today={today} setUp={setUp} /> : null}
      {committee.slots.length > 0 ? <CommitteePositions {...props} /> : null}
      <CommitteeMembers {...props} />
      {committee.erased.length > 0 ? <ErasedMembers periods={committee.erased} /> : null}
    </div>
  )
}

function CommitteeHeading({ roster: { year, years, today }, committee, name }: CommitteeProps) {
  const t = useTranslations("OrgAdmin.committees")
  const isAnnual = committee.organisationYear !== null

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 className="font-heading text-xl font-semibold">{name}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {isNamedCommittee(committee.type) && committee.groupId ? (
          <GroupNameActions groupId={committee.groupId} name={name} />
        ) : null}
        {isAnnual ? (
          <YearStepper
            year={year}
            years={years}
            today={today}
            link={(target) => committeeLink(committee.key, target)}
          />
        ) : (
          <Badge variant="outline">{t("ongoing")}</Badge>
        )}
      </div>
    </div>
  )
}

function CommitteePositions({ roster: { year, helpers }, committee }: CommitteeProps) {
  const t = useTranslations("OrgAdmin")
  const labels = useTranslations("Groups.positionLabels")

  /** Board and Choir Positions grant a place here, but are filled on their own pages. */
  function managedAt({ contextType }: PositionSlot) {
    if (contextType === GroupType.Board) return { link: boardLink(year), label: t("board.setHere") }
    if (contextType === GroupType.Choir) {
      return { link: linkOptions({ to: "/admin/choir-positions" }), label: t("choirPositions.setHere") }
    }
    return undefined
  }

  /** Several Choirs have the same Position, so it is named with its Choir. */
  function label({ choir, positionCode }: PositionSlot) {
    if (!choir) return undefined
    return t("positions.inContext", { position: labels(positionCodeKey(positionCode)), context: choir.name })
  }

  return (
    <section aria-label={t("committees.positions")} className="flex flex-col divide-y rounded-2xl border px-4 *:py-1">
      {committee.slots.map((slot) => (
        <SlotRow
          key={slot.key}
          slot={slot}
          helpers={helpers[slot.key]}
          managedAt={managedAt(slot)}
          label={label(slot)}
        />
      ))}
    </section>
  )
}

function CommitteeMembers({ roster: { choirs, year, today }, committee, name }: CommitteeProps) {
  const t = useTranslations("OrgAdmin.committees")
  const { type, slots, members } = committee
  const isAnnual = committee.organisationYear !== null
  const editable = isAnnual ? yearPhase(year, today) !== "ended" : committee.groupId !== null

  if (type === GroupType.RecruitmentCommittee) {
    return <RecruitmentRoster committee={committee} name={name} slots={slots} editable={editable} />
  }

  const hasHelpers = GROUP_POLICIES[type].directMembership === "helpers"
  // Every Choir should be represented in the nomination committee.
  const representsChoirs = type === GroupType.NominationCommittee
  return (
    <>
      {representsChoirs ? <ChoirCoverage choirs={choirs} members={members} /> : null}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">{t(hasHelpers ? "helperCount" : "memberCount", { count: members.length })}</h3>
          {editable ? <AddMembersDialog committee={committee} name={name} slots={slots} /> : null}
        </div>
        <Roster members={members} name={name} editable={editable} showChoirs={representsChoirs} />
      </section>
    </>
  )
}

function ErasedMembers({ periods }: { periods: ErasedPeriod[] }) {
  return (
    <ul className="divide-y rounded-2xl border">
      {periods.map((period) => (
        <li key={period.id} className="flex min-h-12 items-center px-4 py-1">
          <ErasedPerson period={period} />
        </li>
      ))}
    </ul>
  )
}
