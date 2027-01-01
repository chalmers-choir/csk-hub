import {
  GroupType,
  groupTypeKey,
  NAMED_COMMITTEE_TYPES,
  type NamedCommitteeType
} from "@csk-hub/shared/core/org-structure"
import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure/limits"
import type { ReactElement } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { archiveGroupMutation, createOtherGroupMutation, renameGroupMutation } from "../mutations"
import { GroupCommandDialog } from "../GroupCommandDialog"

export function CreateOtherGroupDialog({ trigger }: { trigger: ReactElement }) {
  const t = useTranslations("OrgAdmin.committees")
  const groups = useTranslations("Groups")
  return (
    <GroupCommandDialog
      trigger={trigger}
      title={t("create")}
      description={t("createDescription")}
      defaultValues={{ name: "", type: GroupType.Other as NamedCommitteeType }}
      mutation={createOtherGroupMutation}
      submitLabel={groups("create")}
    >
      {(form) => (
        <>
          <form.AppField name="type">
            {(field) => (
              <field.SelectField
                label={t("kind")}
                options={NAMED_COMMITTEE_TYPES.map((value) => ({
                  value,
                  label: groups(`types.${groupTypeKey(value)}`)
                }))}
              />
            )}
          </form.AppField>
          <form.AppField name="name">
            {(field) => <field.InputField label={groups("name")} maxLength={NAME_MAX_LENGTH} required />}
          </form.AppField>
        </>
      )}
    </GroupCommandDialog>
  )
}

export function GroupNameActions({ groupId, name, active }: { groupId: string; name: string; active: boolean }) {
  const t = useTranslations("Groups")
  return (
    <>
      <GroupCommandDialog
        trigger={
          <Button type="button" variant="ghost" size="sm">
            {t("rename")}
          </Button>
        }
        title={t("renameTitle", { name })}
        defaultValues={{ groupId, name }}
        mutation={renameGroupMutation}
        submitLabel={t("rename")}
      >
        {(form) => (
          <form.AppField name="name">
            {(field) => <field.InputField label={t("name")} required maxLength={NAME_MAX_LENGTH} />}
          </form.AppField>
        )}
      </GroupCommandDialog>
      {active ? (
        <GroupCommandDialog
          trigger={
            <Button type="button" variant="ghost" size="sm">
              {t("archive")}
            </Button>
          }
          title={t("archiveTitle", { name })}
          description={t("archiveDescription")}
          defaultValues={{ groupId }}
          mutation={archiveGroupMutation}
          submitLabel={t("archive")}
          destructive
        />
      ) : null}
    </>
  )
}
