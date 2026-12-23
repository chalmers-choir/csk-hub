import { useMutation } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { DialogClose } from "@/shared/ui/base/dialog"
import { FieldError, FieldGroup } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { type InvitationChoice, InvitationStatusField, invitationStatusOf } from "../association/InvitationStatusField"
import { addUserMutation } from "../mutations"

export function AddUserForm() {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const addUser = useMutation(addUserMutation)

  // The fields clear once the invitation settles, whether or not it went through.
  const form = useAppForm({
    defaultValues: { name: "", email: "", associationStatus: "active" as InvitationChoice },
    onSubmit: ({ value }) =>
      addUser.mutate(
        { ...value, associationStatus: invitationStatusOf(value.associationStatus) },
        {
          onSuccess: ({ delivery, email }) =>
            toast.add(
              delivery === "sent"
                ? { type: "success", title: t("inviteSent"), description: t("inviteSentDescription", { email }) }
                : { type: "warning", title: t("inviteNotSent"), description: t("inviteNotSentDescription", { email }) }
            ),
          onSettled: () => form.reset()
        }
      )
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="space-y-6"
    >
      <FieldGroup>
        <form.AppField name="name">
          {(field) => <field.InputField label={common("name")} type="text" autoComplete="name" required />}
        </form.AppField>
        <form.AppField name="email">
          {(field) => <field.InputField label={common("email")} type="email" autoComplete="email" required />}
        </form.AppField>
        <form.AppField name="associationStatus">
          {(field) => (
            <InvitationStatusField value={field.state.value} onChange={(value) => field.handleChange(value)} />
          )}
        </form.AppField>
        <FieldError>{addUser.error ? t(`addErrors.${addUser.error.kind}`) : undefined}</FieldError>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={addUser.isPending}>
          {addUser.isPending ? t("adding") : t("add")}
        </Button>
        <DialogClose render={<Button type="button" variant="ghost" />}>{common("cancel")}</DialogClose>
      </div>
    </form>
  )
}
