import { app } from "@csk-hub/shared/core/config/app"
import { ADMIN_ROLE, hasAdminRole, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { MoreHorizontalIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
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
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { type UserAction, userActionMutation } from "./mutations"

type DialogCopy = {
  title: string
  description: string
  submitLabel: string
  tone: "default" | "warning" | "destructive"
  requiresConfirmation: boolean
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
    activate: {
      title: t("activate"),
      description: t("activateDescription", { appName: app.name }),
      submitLabel: t("activate"),
      tone: "warning",
      requiresConfirmation: false,
      success: () => ({
        title: t("memberActivated"),
        description: t("memberCanSignIn", { memberName: userName })
      })
    },
    deactivate: {
      title: t("deactivate"),
      description: t("deactivateDescription"),
      submitLabel: t("deactivate"),
      tone: "destructive",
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
      tone: "destructive",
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
      tone: "default",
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
      tone: "destructive",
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
      tone: "default",
      requiresConfirmation: false,
      success: () => ({
        title: t("roleUpdated"),
        description: t("roleUpdatedDescription", { memberName: userName })
      })
    }
  }
}

export function UserActions({
  onDetails,
  userId,
  userName,
  email,
  inactive,
  hasPassword,
  twoFactorEnabled,
  role
}: {
  onDetails: () => void
  userId: string
  userName: string
  email: string
  inactive: boolean
  hasPassword: boolean
  twoFactorEnabled: boolean
  role: string
}) {
  const t = useTranslations("Members")
  const userActionConfig = getUserActionConfig(t, userName, email)
  const userAction = useMutation(userActionMutation)
  const pending = userAction.isPending
  const [dialogAction, setDialogAction] = useState<UserAction | null>(null)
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

  function closeDialog() {
    setDialogAction(null)
    form.setFieldValue("confirmation", "")
  }

  const dialogCopy = userActionConfig[dialogAction ?? "activate"]

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("actionsFor", { memberName: userName })}>
              <MoreHorizontalIcon aria-hidden="true" />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onDetails}>{t("details")}</DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              form.setFieldValue("admin", hasAdminRole(role))
              setDialogAction("role")
            }}
          >
            {t("manageRoles")}
          </DropdownMenuItem>
          {!hasPassword ? (
            <DropdownMenuItem onClick={() => setDialogAction("invite")}>{t("sendInvitation")}</DropdownMenuItem>
          ) : null}
          {twoFactorEnabled ? (
            <DropdownMenuItem onClick={() => setDialogAction("resetTwoFactor")}>{t("resetTwoFactor")}</DropdownMenuItem>
          ) : null}
          {inactive ? (
            <DropdownMenuItem className="text-warning focus:text-warning" onClick={() => setDialogAction("activate")}>
              {t("activate")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem variant="destructive" onClick={() => setDialogAction("deactivate")}>
              {t("deactivate")}
            </DropdownMenuItem>
          )}
          {inactive ? (
            <DropdownMenuItem variant="destructive" onClick={() => setDialogAction("delete")}>
              {t("delete")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={dialogAction !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        title={t("dialogTitle", { action: dialogCopy.title, memberName: userName })}
        description={dialogCopy.description}
        confirmLabel={dialogCopy.submitLabel}
        tone={dialogCopy.tone}
        pending={pending}
        confirmDisabled={dialogCopy.requiresConfirmation && deleteConfirmation !== requiredDeleteConfirmation}
        onConfirm={() => void form.handleSubmit()}
      >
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
      </ConfirmDialog>
    </>
  )
}
