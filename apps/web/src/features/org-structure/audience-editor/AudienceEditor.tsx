import type { PastGroupType } from "@csk-hub/shared/core/org-structure"
import {
  ACTIVE_ONLY,
  EVERY_STATUS,
  MEMBERSHIP_STATUSES,
  type MembershipSelection
} from "@csk-hub/shared/shared/visibility"
import { AnimatePresence } from "motion/react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { MembershipFields } from "./Membership"
import { type AudienceKind, CHECKLIST_KINDS, hasSomethingToPick, targetsFor } from "./audience-kind"
import { PateterSelect } from "./PateterSelect"
import { Unfold } from "./Unfold"
import { TargetChecklist } from "./TargetChecklist"
import type { AudienceGroup, AudienceTarget } from "./audience-target"

export type { AudienceGroup, AudienceTarget }

export type AudienceValue = {
  kind: AudienceKind
  /** Kept while another kind is chosen, so that changing back loses nothing. Save `targetsFor` the kind. */
  targets: AudienceTarget[]
  membership: MembershipSelection
}

/** Who a Post or an Event is for: everyone in CSK, whole Groups of one kind, or those who can sing a Voice. */
export function AudienceEditor({
  value,
  onChange,
  groups,
  pastGroupTypes,
  error
}: {
  value: AudienceValue
  onChange: (value: AudienceValue) => void
  groups: readonly AudienceGroup[]
  /** The types whose past committees can be chosen all at once. */
  pastGroupTypes: readonly PastGroupType[]
  /** What is wrong with the audience as a whole. */
  error?: string
}) {
  const { kind, targets, membership } = value
  const t = useTranslations("Audience")
  const id = useId()
  const setTargets = (next: AudienceTarget[]) => onChange({ ...value, targets: next })
  // Pateter have often stopped singing, so they start with every status. Any other choice gets back what it had.
  const [membershipElsewhere, setMembershipElsewhere] = useState(kind === "pateter" ? ACTIVE_ONLY : membership)
  function chooseKind(next: AudienceKind) {
    if (next === "pateter") {
      setMembershipElsewhere(membership)
      onChange({ ...value, kind: next, membership: EVERY_STATUS })
      return
    }
    const isUntouched = kind === "pateter" && MEMBERSHIP_STATUSES.every((status) => membership[status])
    onChange({ ...value, kind: next, membership: isUntouched ? membershipElsewhere : membership })
  }
  // What is already chosen stays, also when the author may no longer pick it.
  const choices = (["all", ...CHECKLIST_KINDS, "pateter"] as const).filter(
    (choice) =>
      choice === kind ||
      hasSomethingToPick(choice, groups, pastGroupTypes) ||
      targetsFor(choice, targets, groups).length > 0
  )
  const invalid = Boolean(error) && kind === ""
  return (
    <div className="flex flex-col gap-4">
      <FieldSet data-invalid={invalid}>
        <FieldLegend variant="label">{t("label")}</FieldLegend>
        <RadioGroup value={kind} onValueChange={(next) => chooseKind(next as AudienceKind)}>
          {choices.map((choice) => (
            <div key={choice}>
              <Field orientation="horizontal" data-invalid={invalid}>
                <RadioGroupItem id={id + choice} value={choice} aria-invalid={invalid || undefined} />
                <FieldLabel htmlFor={id + choice} className="font-normal">
                  {t(`kinds.${choice}`)}
                </FieldLabel>
              </Field>
              <AnimatePresence initial={false}>
                {choice === "all" || choice !== kind ? null : (
                  <Unfold key={choice} className="pl-7">
                    {choice === "pateter" ? (
                      <PateterSelect
                        groups={groups}
                        pastGroupTypes={pastGroupTypes}
                        targets={targets}
                        onChange={setTargets}
                      />
                    ) : (
                      <TargetChecklist kind={choice} groups={groups} targets={targets} onChange={setTargets} />
                    )}
                  </Unfold>
                )}
              </AnimatePresence>
            </div>
          ))}
        </RadioGroup>
      </FieldSet>
      <FieldError>{error}</FieldError>
      <MembershipFields
        required
        value={membership}
        onChange={(change) => onChange({ ...value, membership: { ...membership, ...change } })}
      />
    </div>
  )
}
