import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { AudienceEditor, type AudienceTarget, type AudienceValue } from "@/features/org-structure/audience-editor"
import { Button } from "@/shared/ui/base/button"
import { DialogClose, DialogFooter, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { type AddressOptions, type PostAddress } from "./post-address"

import { visibilityOf } from "@/features/org-structure/audience-editor"

const MAX_TARGETS = 100

/** Mounts each time the dialog opens, so Cancel leaves nothing behind. */
export function AddressEditor({
  initial,
  onDone,
  ...props
}: AddressOptions & { initial: PostAddress; onDone: (address: PostAddress) => void }) {
  const { options, targetErrors, audienceInvalid } = props
  const t = useTranslations("Posts")
  const common = useTranslations("Common")
  const formatValidation = useValidationMessage()
  const { publisherGroupId } = initial
  const [audience, setAudience] = useState<AudienceValue>(() => initialAudience(initial))
  const allowedGroupIds = options.audiencesByPublisher[publisherGroupId ?? ""] ?? []
  const isAudienceMissing = Boolean(audienceInvalid) && audience.kind === ""

  /** A Group chosen earlier stays readable once the publisher may no longer address it. */
  function groupOptions({ groupId }: AudienceTarget) {
    return options.groups.flatMap(({ id, name, active }) => {
      if (allowedGroupIds.includes(id)) return [{ value: id, label: name }]
      if (id !== groupId) return []
      return [{ value: id, label: t(active ? "targetNoLongerAvailable" : "archivedGroup", { name }), disabled: true }]
    })
  }

  function done() {
    const targets = audience.kind === "targets" ? audience.targets : []
    const audienceAll = audience.kind === "all"
    const legacyVisibility = initial.audienceAll && (initial.targets.length > 0 || initial.includeFormer)
    onDone({
      ...initial,
      ...(legacyVisibility
        ? { visibility: visibilityOf(initial.audienceAll && initial.targets.length > 0, initial.includeFormer) }
        : {}),
      audienceAll,
      includeFormer: audienceAll && initial.includeFormer && initial.targets.length === 0,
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
        groupOptions={groupOptions}
        maxTargets={MAX_TARGETS}
        incompleteTargets={targetErrors}
        error={isAudienceMissing ? formatValidation({ message: validationMessageIds.audienceRequired }) : undefined}
      />
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
        <Button type="button" onClick={done}>
          {t("addressDone")}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Nothing is chosen until the Member picks one, so nobody publishes to everyone by accident. */
function initialAudience({ audienceAll, targets }: PostAddress): AudienceValue {
  return { kind: targets.length ? "targets" : audienceAll ? "all" : "", targets }
}
