import { useTranslations } from "@/core/i18n/translations"
import { CommandDialog } from "@/shared/forms/CommandDialog"
import { updateUserDetailsMutation } from "./mutations"
import type { UserListItem } from "./queries"

export function UserDetailsDialog({ user, onClose }: { user: UserListItem; onClose: () => void }) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")

  return (
    <CommandDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("details")}
      defaultValues={{
        userId: user.id,
        name: user.name,
        email: user.email,
        joinedAt: user.joinedAt,
        initialJoinedAt: user.joinedAt
      }}
      mutation={updateUserDetailsMutation}
      submitLabel={common("save")}
      pendingLabel={common("save")}
      cancelLabel={common("cancel")}
      successMessage={t("detailsSaved")}
      errorMessage={(error) => (error === "email-exists" ? t("addErrors.email-exists") : t("detailsFailed"))}
    >
      {(form) => (
        <>
          <form.AppField name="name">{(field) => <field.InputField label={common("name")} required />}</form.AppField>
          <form.AppField name="email">
            {(field) => (
              <field.InputField label={common("email")} type="email" description={t("emailChangeWarning")} required />
            )}
          </form.AppField>
          <form.AppField name="joinedAt">
            {(field) => <field.InputField label={t("joined")} type="date" required />}
          </form.AppField>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 border-t pt-4">
            <dt className="text-muted-foreground">{t("userId")}</dt>
            <dd className="min-w-0 break-all">{user.id}</dd>
          </dl>
        </>
      )}
    </CommandDialog>
  )
}
