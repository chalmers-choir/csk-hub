import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure/limits"
import type { ReactElement } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { archiveGroupMutation, createOtherGroupMutation, renameGroupMutation } from "../../mutations"
import { GroupCommandDialog } from "../group-command-dialog"

export function CreateOtherGroupDialog({ trigger }: { trigger: ReactElement }) {
  const t = useTranslations("OrgAdmin.committees")
  const groups = useTranslations("Groups")
  return (
    <GroupCommandDialog
      trigger={trigger}
      title={t("create")}
      description={t("createDescription")}
      defaultValues={{ name: "" }}
      mutation={createOtherGroupMutation}
      submitLabel={groups("create")}
    >
      {(form) => (
        <form.AppField name="name">
          {(field) => <field.InputField label={groups("name")} maxLength={NAME_MAX_LENGTH} required />}
        </form.AppField>
      )}
    </GroupCommandDialog>
  )
}

export function GroupNameActions({ groupId, name }: { groupId: string; name: string }) {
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
    </>
  )
}
