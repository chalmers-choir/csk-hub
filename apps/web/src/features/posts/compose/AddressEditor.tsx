import { stockholmToday } from "@csk-hub/shared/core/dates"
import { audienceMembershipSchema } from "@csk-hub/shared/shared/visibility"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import {
  AudienceEditor,
  audienceKindOf,
  pastYearOf,
  audienceMembershipOf,
  type AudienceGroup,
  type AudienceValue,
  targetsFor,
  visibilityOf
} from "@/features/org-structure/audience-editor"
import { Button } from "@/shared/ui/base/button"
import { DialogClose, DialogFooter, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { type AddressOptions, type PostAddress } from "./post-address"

/** Mounts each time the dialog opens, so Cancel leaves nothing behind. */
export function AddressEditor({
  initial,
  onDone,
  ...props
}: AddressOptions & { initial: PostAddress; onDone: (address: PostAddress) => void }) {
  const { options, audienceInvalid } = props
  const t = useTranslations("Posts")
  const common = useTranslations("Common")
  const formatValidation = useValidationMessage()
  const { publisherGroupId } = initial
  const allowedGroupIds = options.audiencesByPublisher[publisherGroupId ?? ""] ?? []
  const wasChosen = (id: string) => initial.targets.some(({ groupId }) => groupId === id)
  // A committee that is over may be addressed for its pateter, although it is no longer active. A Group chosen earlier
  // stays readable once the publisher may no longer address it.
  const groups: AudienceGroup[] = options.groups
    .filter(({ id, active }) => active || allowedGroupIds.includes(id) || wasChosen(id))
    .map(({ id, name, type, active, ...end }) => ({
      value: id,
      label: name,
      type,
      pastYear: pastYearOf({ type, ...end }, stockholmToday()),
      unavailableLabel: allowedGroupIds.includes(id)
        ? undefined
        : t(active ? "targetNoLongerAvailable" : "archivedGroup", { name })
    }))
  const [audience, setAudience] = useState<AudienceValue>(() => initialAudience(initial, groups))
  const targets = targetsFor(audience.kind, audience.targets, groups)
  const hasAudience = audience.kind === "all" || targets.length > 0
  const isAudienceMissing = Boolean(audienceInvalid) && audience.kind === ""

  function done() {
    const wasVisibleToAll = initial.audienceAll && initial.targets.length > 0
    onDone({
      ...initial,
      ...(wasVisibleToAll ? { visibility: initial.visibility ?? visibilityOf(true, initial.includeFormer) } : {}),
      audienceMembership: audience.membership,
      audienceAll: audience.kind === "all",
      includeFormer: false,
      targets
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("addressTitle")}</DialogTitle>
      </DialogHeader>
      <AudienceEditor
        value={audience}
        onChange={setAudience}
        groups={groups}
        pastGroupTypes={options.pastGroupTypes}
        error={isAudienceMissing ? formatValidation({ message: validationMessageIds.audienceRequired }) : undefined}
      />
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
        <Button
          type="button"
          disabled={!hasAudience || !audienceMembershipSchema.safeParse(audience.membership).success}
          onClick={done}
        >
          {t("addressDone")}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Nothing is chosen until the Member picks one, so nobody publishes to everyone by accident. */
function initialAudience(address: PostAddress, groups: AudienceGroup[]): AudienceValue {
  const { audienceAll, targets } = address
  const membership = audienceMembershipOf({ ...address, hasTargets: targets.length > 0 })
  return { kind: audienceKindOf(audienceAll, targets, groups), targets, membership }
}
