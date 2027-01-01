import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { AudienceEditor, type AudienceTarget, type AudienceValue } from "@/features/org-structure/audience-editor"
import { SelectField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { DialogClose, DialogFooter, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Field, FieldLabel } from "@/shared/ui/base/field"
import { type AddressOptions, lostPublisher, type PostAddress, usePublisherChoices } from "./post-address"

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
  const [publisherGroupId, setPublisherGroupId] = useState(initial.publisherGroupId)
  const [audience, setAudience] = useState<AudienceValue>(() => initialAudience(initial))
  const allowedGroupIds = options.audiencesByPublisher[publisherGroupId ?? ""] ?? []
  const isAudienceMissing = Boolean(audienceInvalid) && audience.kind === ""

  function changePublisher(next: string) {
    // Targets the new publisher may not address would fail on save; drop them now.
    const usable = options.audiencesByPublisher[next] ?? []
    setAudience({
      ...audience,
      targets: audience.targets.filter(({ groupId }) => groupId === null || usable.includes(groupId))
    })
    setPublisherGroupId(next || null)
  }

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
    // Without a Target left, "everyone may see it" would make the Post one for everyone.
    const audienceAll = audience.kind === "all" || (audience.visibleToAll && targets.length > 0)
    onDone({
      publisherGroupId,
      audienceAll,
      aimAtActive: audience.aimAtActive,
      includeFormer: audienceAll && audience.includeFormer,
      targets
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("addressTitle")}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <Publisher {...props} publisherGroupId={publisherGroupId} onChange={changePublisher} />
        <AudienceEditor
          key={publisherGroupId}
          value={audience}
          onChange={setAudience}
          groupOptions={groupOptions}
          maxTargets={MAX_TARGETS}
          incompleteTargets={targetErrors}
          error={isAudienceMissing ? formatValidation({ message: validationMessageIds.audienceRequired }) : undefined}
        />
      </div>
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
function initialAudience({ audienceAll, aimAtActive, includeFormer, targets }: PostAddress): AudienceValue {
  if (targets.length > 0) return { kind: "targets", visibleToAll: audienceAll, aimAtActive, includeFormer, targets }
  return { kind: audienceAll ? "all" : "", visibleToAll: false, aimAtActive, includeFormer, targets }
}

function Publisher({
  publisherGroupId,
  onChange,
  ...props
}: AddressOptions & { publisherGroupId: string | null; onChange: (publisherGroupId: string) => void }) {
  const { options, identityFixed } = props
  const publisherChoices = usePublisherChoices()
  const t = useTranslations("Posts")

  if (identityFixed) {
    return (
      <Field>
        <FieldLabel>{t("publisherLabel")}</FieldLabel>
        <p className="text-sm">
          {options.groups.find((group) => group.id === publisherGroupId)?.name ?? t("personalPublisher")}
        </p>
      </Field>
    )
  }

  const lost = lostPublisher(publisherGroupId, props)
  return (
    <SelectField
      label={t("publisherLabel")}
      value={publisherGroupId ?? ""}
      invalid={Boolean(lost)}
      error={lost ? t("publisherNoLongerAvailable", { name: lost.name }) : undefined}
      options={[
        ...publisherChoices(options).map(({ id, name, heading }) => ({
          value: id === "personal" ? "" : id,
          label: name,
          heading
        })),
        ...(lost ? [{ value: lost.id, label: lost.name, disabled: true }] : [])
      ]}
      onValueChange={onChange}
    />
  )
}
