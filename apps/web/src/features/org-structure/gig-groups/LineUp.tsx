import type { GigGroup, RosterMember } from "@csk-hub/shared/features/org-structure/model"
import { tenureStatus } from "@csk-hub/shared/features/org-structure/roster"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { CorrectRecord } from "../member-history/CorrectRecord"
import { usePeople } from "../PeopleContext"
import { useShortDate } from "../positions/SlotRow"
import { leads } from "./leads"
import { LineUpEditor } from "./LineUpEditor"
import { Balance, VoiceColumns } from "./VoiceColumns"

/** Editing gathers every change of a refill and saves them together. */
export function LineUp({ gigGroup }: { gigGroup: GigGroup }) {
  const t = useTranslations("OrgAdmin.gigGroups")
  const [editing, setEditing] = useState(false)
  if (editing) return <LineUpEditor gigGroup={gigGroup} onDone={() => setEditing(false)} />
  const voices = gigGroup.members.flatMap(({ voice }) => (voice ? [voice] : []))
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Balance voices={voices} />
        {gigGroup.active ? (
          <Button type="button" onClick={() => setEditing(true)}>
            {t("edit")}
          </Button>
        ) : null}
      </div>
      <VoiceColumns count={(voice) => voices.filter((own) => own === voice).length}>
        {(voice) => (
          <ul className="flex flex-col gap-1">
            {gigGroup.members
              .filter((member) => member.voice === voice)
              .map((member) => (
                <li key={member.membershipId} className="flex items-center justify-between gap-1">
                  <MemberName member={member} leads={leads(gigGroup, member.userId)} />
                  <CorrectRecord
                    userId={member.userId}
                    name={member.name}
                    record={{ kind: "membership", id: member.membershipId }}
                  />
                </li>
              ))}
          </ul>
        )}
      </VoiceColumns>
    </section>
  )
}

function MemberName({ member, leads }: { member: RosterMember; leads: boolean }) {
  const t = useTranslations("OrgAdmin")
  const labels = useTranslations("Groups.positionLabels")
  const { today } = usePeople()
  const date = useShortDate()
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Link to="/members/$memberId" params={{ memberId: member.userId }} className="underline-offset-4 hover:underline">
        {member.name}
      </Link>
      {leads ? <Badge variant="outline">{labels("GigLeader")}</Badge> : null}
      {tenureStatus(member, today) === "planned" ? (
        <span className="text-xs text-muted-foreground">
          {t("positions.startsOn", { date: date(member.startDate) })}
        </span>
      ) : member.endDate ? (
        <span className="text-xs text-muted-foreground">{t("gigGroups.leaves", { date: date(member.endDate) })}</span>
      ) : null}
    </span>
  )
}
