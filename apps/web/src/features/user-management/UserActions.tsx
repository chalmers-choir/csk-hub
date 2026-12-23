import { app } from "@csk-hub/shared/core/config/app"
import { type AssociationStatus, keepsHubAccess } from "@csk-hub/shared/features/user-management/association"
import { ADMIN_ROLE, hasAdminRole, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { MoreHorizontalIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/form"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/shared/ui/base/alert-dialog"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import { Input } from "@/shared/ui/base/input"
import { toast } from "@/shared/ui/base/toast"
import { AssociationStatusDialog } from "./association/AssociationStatusDialog"
import { type UserAction, userActionMutation } from "./mutations"

const destructiveMenuItemClassName =
  "!text-destructive hover:!bg-destructive/20 focus:!bg-destructive/20 data-highlighted:!bg-destructive/20 focus:!text-destructive"
const reactivateButtonClassName =
  "bg-yellow-400 text-yellow-950 hover:bg-yellow-300 dark:bg-yellow-500 dark:hover:bg-yellow-400"

type DialogCopy = {
  title: string
  description: string
  submitLabel: string
  submitVariant: "default" | "destructive"
  requiresConfirmation: boolean
  submitClassName?: string
}

type UserActionConfig = DialogCopy & {
  success: () => { title: string; description: string }
}

function getUserActionConfig(
  t: ReturnType<typeof useTranslations<"Members">>,
  userName: string,
  email: string
): Record<UserAction, UserActionConfig> {
  return {
    reactivate: {
      title: t("reactivate"),
      description: t("reactivateDescription", { appName: app.name }),
      submitLabel: t("reactivate"),
      submitVariant: "default",
      requiresConfirmation: false,
      submitClassName: reactivateButtonClassName,
      success: () => ({
        title: t("memberReactivated"),
        description: t("memberCanSignIn", { memberName: userName })
      })
    },
    deactivate: {
      title: t("deactivate"),
      description: t("deactivateDescription"),
      submitLabel: t("deactivate"),
      submitVariant: "destructive",
      requiresConfirmation: false,
      success: () => ({
        title: t("memberDeactivated"),
        description: t("memberNoLongerHasAccess", { memberName: userName })
      })
    },
    delete: {
      title: t("delete"),
      description: t("deleteDescription"),
      submitLabel: t("delete"),
      submitVariant: "destructive",
      requiresConfirmation: true,
      success: () => ({
        title: t("memberDeleted"),
        description: t("memberPermanentlyDeleted", { memberName: userName })
      })
    },
    invite: {
      title: t("sendInvitationTo"),
      description: t("sendInvitationDescription"),
      submitLabel: t("sendInvitation"),
      submitVariant: "default",
      requiresConfirmation: false,
      success: () => ({
        title: t("invitationSent"),
        description: t("inviteSentDescription", { email })
      })
    },
    resetTwoFactor: {
      title: t("resetTwoFactorFor"),
      description: t("resetTwoFactorDescription"),
      submitLabel: t("resetTwoFactor"),
      submitVariant: "destructive",
      requiresConfirmation: false,
      success: () => ({
        title: t("twoFactorReset"),
        description: t("twoFactorResetDescription", { memberName: userName })
      })
    },
    role: {
      title: t("manageRolesFor"),
      description: t("manageRolesDescription"),
      submitLabel: t("saveRoles"),
      submitVariant: "default",
      requiresConfirmation: false,
      success: () => ({
        title: t("roleUpdated"),
        description: t("roleUpdatedDescription", { memberName: userName })
      })
    }
  }
}

export function UserActions({
  userId,
  userName,
  email,
  deactivated,
  associationStatus,
  hasPassword,
  twoFactorEnabled,
  role
}: {
  userId: string
  userName: string
  email: string
  deactivated: boolean
  associationStatus: AssociationStatus | null
  hasPassword: boolean
  twoFactorEnabled: boolean
  role: string
}) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const userActionConfig = getUserActionConfig(t, userName, email)
  const userAction = useMutation(userActionMutation)
  const pending = userAction.isPending
  const [dialogAction, setDialogAction] = useState<UserAction | null>(null)
  const [changingStatus, setChangingStatus] = useState(false)
  const form = useAppForm({
    defaultValues: { confirmation: "", admin: hasAdminRole(role) },
    onSubmit: ({ value }) => {
      if (!dialogAction) return
      userAction.mutate(
        {
          action: dialogAction,
          userId,
          confirmation: value.confirmation,
          roles: value.admin ? [USER_ROLE, ADMIN_ROLE] : [USER_ROLE]
        },
        {
          onSuccess: () => {
            closeDialog()
            toast.add({ type: "success", ...dialogCopy.success() })
          },
          onError: (error) =>
            toast.add({
              type: "error",
              title: t("memberActionFailed"),
              description: t(`memberActionErrors.${error.kind}`)
            })
        }
      )
    }
  })
  const deleteConfirmation = useSelector(form.store, (state) => state.values.confirmation)
  const requiredDeleteConfirmation = `delete ${userName}`
  const formId = `user-action-${userId}`

  function closeDialog() {
    setDialogAction(null)
    form.setFieldValue("confirmation", "")
  }

  const dialogCopy = userActionConfig[dialogAction ?? "reactivate"]

  return (
    <>
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("actionsFor", { memberName: userName })}>
              <MoreHorizontalIcon aria-hidden="true" />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => {
              form.setFieldValue("admin", hasAdminRole(role))
              setDialogAction("role")
            }}
          >
            {t("manageRoles")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setChangingStatus(true)}>{t("changeStatus")}</DropdownMenuItem>
          {!hasPassword ? (
            <DropdownMenuItem onClick={() => setDialogAction("invite")}>{t("sendInvitation")}</DropdownMenuItem>
          ) : null}
          {twoFactorEnabled ? (
            <DropdownMenuItem onClick={() => setDialogAction("resetTwoFactor")}>{t("resetTwoFactor")}</DropdownMenuItem>
          ) : null}
          {deactivated ? (
            <DropdownMenuItem
              className="text-yellow-700 focus:text-yellow-800 dark:text-yellow-400 dark:focus:text-yellow-300"
              onClick={() => setDialogAction("reactivate")}
            >
              {t("reactivate")}
            </DropdownMenuItem>
          ) : keepsHubAccess(associationStatus) ? null : (
            <DropdownMenuItem className={destructiveMenuItemClassName} onClick={() => setDialogAction("deactivate")}>
              {t("deactivate")}
            </DropdownMenuItem>
          )}
          {deactivated ? (
            <DropdownMenuItem className={destructiveMenuItemClassName} onClick={() => setDialogAction("delete")}>
              {t("delete")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AssociationStatusDialog
        userId={userId}
        userName={userName}
        status={associationStatus}
        open={changingStatus}
        onOpenChange={setChangingStatus}
      />
      <AlertDialog
        open={dialogAction !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("dialogTitle", { action: dialogCopy.title, memberName: userName })}</AlertDialogTitle>
            <AlertDialogDescription>{dialogCopy.description}</AlertDialogDescription>
          </AlertDialogHeader>
          {dialogCopy.requiresConfirmation ? (
            <div className="space-y-2">
              <label htmlFor={`delete-confirmation-${userId}`} className="text-sm font-medium">
                {t("typeToConfirm", { confirmation: requiredDeleteConfirmation })}
              </label>
              <form.Field name="confirmation">
                {(field) => (
                  <Input
                    id={`delete-confirmation-${userId}`}
                    name={field.name}
                    form={formId}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    placeholder={requiredDeleteConfirmation}
                    autoComplete="off"
                    spellCheck={false}
                  />
                )}
              </form.Field>
            </div>
          ) : null}
          {dialogAction === "role" ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <form.Field name="admin">
                  {(field) => (
                    <Checkbox
                      id={`admin-role-${userId}`}
                      checked={field.state.value}
                      onCheckedChange={field.handleChange}
                    />
                  )}
                </form.Field>
                <label htmlFor={`admin-role-${userId}`} className="text-sm font-medium">
                  {t("admin")}
                  <span className="block text-muted-foreground text-xs font-normal">{t("adminDescription")}</span>
                </label>
              </div>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{common("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              type="submit"
              form={formId}
              variant={dialogCopy.submitVariant}
              disabled={
                pending || (dialogCopy.requiresConfirmation && deleteConfirmation !== requiredDeleteConfirmation)
              }
              className={dialogCopy.submitClassName}
            >
              {dialogCopy.submitLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
