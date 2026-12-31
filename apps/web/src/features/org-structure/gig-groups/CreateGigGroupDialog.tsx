import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure/limits"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { createGigGroupMutation } from "../../mutations"
import { GroupCommandDialog } from "../group-command-dialog"

export function CreateGigGroupDialog() {
  const t = useTranslations("OrgAdmin.gigGroups")
  const groups = useTranslations("Groups")
  return (
    <GroupCommandDialog
      trigger={<Button type="button">{t("create")}</Button>}
      title={t("create")}
      defaultValues={{ name: "" }}
      mutation={createGigGroupMutation}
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
