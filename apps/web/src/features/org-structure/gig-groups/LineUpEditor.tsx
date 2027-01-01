import type { GigGroup, Person, RosterMember } from "@csk-hub/shared/features/org-structure/model"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { useMutation } from "@tanstack/react-query"
import { XIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { commandState } from "@/shared/forms/command-state"
import { DateField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { useCommandErrorMessage } from "../GroupCommandDialog"
import { refillGigGroupMutation } from "../mutations"
import { usePeople } from "../PeopleContext"
import { PersonDetail } from "../PersonPicker"
import { Notice } from "../positions/PositionDialogs"
import { AddSingersDialog } from "./AddSingersDialog"
import { leads } from "./leads"
import { MemberEditor } from "./MemberEditor"
import { Balance, VoiceColumns } from "./VoiceColumns"

/** A singer picked to join, saved with the rest of the line-up. */
type Join = { person: Person; voice: VoiceDivision }

export function LineUpEditor({ gigGroup, onDone }: { gigGroup: GigGroup; onDone: () => void }) {
  const t = useTranslations("OrgAdmin.gigGroups")
  const groups = useTranslations("Groups")
  const errorMessage = useCommandErrorMessage()
  const { people, today } = usePeople()
  const [date, setDate] = useState(today)
  const [leaving, setLeaving] = useState<string[]>([])
  const [voices, setVoices] = useState<Record<string, VoiceDivision>>({})
  const [joins, setJoins] = useState<Join[]>([])
  const refill = useMutation(refillGigGroupMutation)
  const state = commandState(refill)
  const pending = refill.isPending

  function setLeaves(membershipId: string, leaves: boolean) {
    const others = leaving.filter((id) => id !== membershipId)
    setLeaving(leaves ? [...others, membershipId] : others)
  }

  const voiceOf = (member: RosterMember) => voices[member.membershipId] ?? member.voice
  const isLeaving = (member: RosterMember) => leaving.includes(member.membershipId)
  const staying = gigGroup.members.filter((member) => !isLeaving(member))
  const lineUp = [...staying.map(voiceOf), ...joins.map(({ voice }) => voice)].filter((voice) => voice !== null)
  const taken = new Set([...gigGroup.members.map(({ userId }) => userId), ...joins.map(({ person }) => person.id)])
  const leavingLeaders = gigGroup.members.filter((member) => isLeaving(member) && leads(gigGroup, member.userId))
  const changedVoice = staying.filter((member) => voiceOf(member) !== member.voice)
  const dirty = leaving.length > 0 || joins.length > 0 || changedVoice.length > 0

  function save() {
    refill.mutate(
      {
        groupId: gigGroup.id,
        date,
        leave: leaving,
        voices: changedVoice.map(({ membershipId }) => ({
          membershipId,
          voice: voices[membershipId] as VoiceDivision
        })),
        join: joins.map(({ person, voice }) => ({ userId: person.id, voice }))
      },
      {
        onSuccess: () => {
          toast.add({ type: "success", title: groups("saved") })
          onDone()
        }
      }
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-primary/40 bg-primary/5 p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full sm:w-64">
            <DateField
              label={t("date")}
              description={t("dateHelp")}
              name="date"
              value={date}
              onValueChange={setDate}
              required
            />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
              {t("cancel")}
            </Button>
            <Button type="button" onClick={save} disabled={pending || !dirty || date === ""}>
              {pending ? groups("saving") : t("save")}
            </Button>
          </div>
        </div>
        {leavingLeaders.map((member) => (
          <Notice key={member.membershipId}>{t("endsLeading", { name: member.name })}</Notice>
        ))}
        <FieldError>{state.status === "error" ? errorMessage(state.error) : undefined}</FieldError>
      </div>
      <Balance voices={lineUp} />
      <VoiceColumns count={(voice) => lineUp.filter((own) => own === voice).length}>
        {(voice) => (
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-2">
              {gigGroup.members
                .filter((member) => voiceOf(member) === voice)
                .map((member) => (
                  <MemberEditor
                    key={member.membershipId}
                    member={member}
                    voice={voice}
                    leaving={isLeaving(member)}
                    capabilities={people.find(({ id }) => id === member.userId)?.voices ?? []}
                    onVoiceChange={(next) => setVoices({ ...voices, [member.membershipId]: next })}
                    onLeavingChange={(leaves) => setLeaves(member.membershipId, leaves)}
                  />
                ))}
              {joins
                .filter((join) => join.voice === voice)
                .map(({ person }) => (
                  <li key={person.id} className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate font-medium text-primary">{person.name}</span>
                    <PersonDetail person={person} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("takeOut", { name: person.name })}
                      onClick={() => setJoins(joins.filter((join) => join.person.id !== person.id))}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </li>
                ))}
            </ul>
            <AddSingersDialog
              voice={voice}
              people={people.filter((person) => !taken.has(person.id) && person.voices.includes(voice))}
              onAdd={(added) => setJoins([...joins, ...added.map((person) => ({ person, voice }))])}
            />
          </div>
        )}
      </VoiceColumns>
    </section>
  )
}
