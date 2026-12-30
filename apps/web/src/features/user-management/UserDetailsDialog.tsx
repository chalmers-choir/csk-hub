import { useTranslations } from "@/core/i18n/translations"
import { CommandDialog } from "@/shared/forms/CommandDialog"
import { updateUserDetailsMutation } from "./mutations"
import type { UserListItem } from "./queries"

export function UserDetailsDialog({ user, onClose }: { user: UserListItem; onClose: () => void }) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const details = [
    [t("userId"), user.id],
    [t("emailVerified"), user.emailVerified ? t("yes") : t("no")],
    [t("passwordSet"), user.hasPassword ? t("yes") : t("no")],
    [t("twoFactorStatus"), user.twoFactorEnabled ? t("yes") : t("no")]
  ]
  return (
    <CommandDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("details")}
      description={t("detailsDescription")}
      defaultValues={{ userId: user.id, name: user.name, email: user.email }}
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
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 border-t pt-4">
            {details.map(([label, value]) => (
              <div className="contents" key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-all">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </CommandDialog>
  )
}
