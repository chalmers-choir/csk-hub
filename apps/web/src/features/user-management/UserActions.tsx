import { AssociationStatusDialog } from "./association/AssociationStatusDialog"
import { ADMIN_ROLE, hasAdminRole, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { type ComponentProps, useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Input } from "@/shared/ui/base/input"
import { toast } from "@/shared/ui/base/toast"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { type UserAction, userActionMutation } from "./mutations"
import { UserActionsMenu } from "./UserActionsMenu"
import { useUserActionCopy } from "./user-action-copy"

type UserActionsProps = Omit<ComponentProps<typeof UserActionsMenu>, "onAction" | "onChangeStatus"> & {
  userId: string
  email: string
  role: string
}

/** The menu of what an Admin can do with a User, and the dialog that confirms what they picked. */
export function UserActions({ userId, email, role, ...menu }: UserActionsProps) {
  const { userName } = menu
  const t = useTranslations("Members")
  const copy = useUserActionCopy({ name: userName, email })
  const userAction = useMutation(userActionMutation)
  const [changingStatus, setChangingStatus] = useState(false)
  const [dialogAction, setDialogAction] = useState<UserAction | null>(null)
  const dialogCopy = copy[dialogAction ?? "reactivate"]

  const form = useAppForm({
    defaultValues: { confirmation: "", admin: hasAdminRole(role) },
    onSubmit: ({ value }) => {
      if (dialogAction) run(dialogAction, value)
    }
  })
  const typedConfirmation = useSelector(form.store, (state) => state.values.confirmation)
  const requiredConfirmation = `delete ${userName}`

  function openDialog(action: UserAction) {
    if (action === "role") form.setFieldValue("admin", hasAdminRole(role))
    setDialogAction(action)
  }

  function closeDialog() {
    setDialogAction(null)
    form.setFieldValue("confirmation", "")
  }

  function run(action: UserAction, { confirmation, admin }: { confirmation: string; admin: boolean }) {
    userAction.mutate(
      { action, userId, confirmation, roles: admin ? [USER_ROLE, ADMIN_ROLE] : [USER_ROLE] },
      {
        onSuccess: () => {
          closeDialog()
          toast.add({ type: "success", ...copy[action].success })
        },
        onError: ({ kind }) =>
          toast.add({
            type: "error",
            title: t("memberActionFailed"),
            description: t(`memberActionErrors.${kind}`)
          })
      }
    )
  }

  return (
    <>
      <UserActionsMenu {...menu} onAction={openDialog} onChangeStatus={() => setChangingStatus(true)} />
      <AssociationStatusDialog
        userId={userId}
        userName={userName}
        status={menu.associationStatus}
        open={changingStatus}
        onOpenChange={setChangingStatus}
      />
      <ConfirmDialog
        open={dialogAction !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        title={t("dialogTitle", { action: dialogCopy.title, memberName: userName })}
        description={dialogCopy.description}
        confirmLabel={dialogCopy.submitLabel}
        tone={dialogCopy.tone}
        pending={userAction.isPending}
        confirmDisabled={dialogCopy.requiresConfirmation && typedConfirmation !== requiredConfirmation}
        onConfirm={() => void form.handleSubmit()}
      >
        {dialogCopy.requiresConfirmation ? (
          <form.Field name="confirmation">
            {({ state, handleChange }) => (
              <TypedConfirmation required={requiredConfirmation} value={state.value} onChange={handleChange} />
            )}
          </form.Field>
        ) : null}
        {dialogAction === "role" ? (
          <form.Field name="admin">
            {({ state, handleChange }) => <AdminRole checked={state.value} onChange={handleChange} />}
          </form.Field>
        ) : null}
      </ConfirmDialog>
    </>
  )
}

function TypedConfirmation({
  required,
  value,
  onChange
}: {
  required: string
  value: string
  onChange: (value: string) => void
}) {
  const t = useTranslations("Members")
  const id = useId()

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {t("typeToConfirm", { confirmation: required })}
      </label>
      <Input
        id={id}
        name="confirmation"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={required}
        autoComplete="off"
        spellCheck={false}
      />
    </div>
  )
}

function AdminRole({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useTranslations("Members")
  const id = useId()

  return (
    <div className="flex items-center gap-3">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id} className="text-sm font-medium">
        {t("admin")}
        <span className="block text-muted-foreground text-xs font-normal">{t("adminDescription")}</span>
      </label>
    </div>
  )
}
