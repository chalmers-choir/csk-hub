import { app } from "@csk-hub/shared/core/config/app"
import { useTranslations } from "@/core/i18n/translations"
import type { UserAction } from "./mutations"

type UserActionCopy = {
  title: string
  description: string
  submitLabel: string
  tone: "default" | "warning" | "destructive"
  /** Whether "delete" and the User's name have to be typed first. */
  requiresConfirmation: boolean
  success: { title: string; description: string }
}

/** What each action's dialog says before it is confirmed, and the toast once it is done. */
export function useUserActionCopy({
  name,
  email
}: {
  name: string
  email: string
}): Record<UserAction, UserActionCopy> {
  const t = useTranslations("Members")

  return {
    reactivate: {
      title: t("reactivate"),
      description: t("reactivateDescription", { appName: app.name }),
      submitLabel: t("reactivate"),
      tone: "warning",
      requiresConfirmation: false,
      success: {
        title: t("memberReactivated"),
        description: t("memberCanSignIn", { memberName: name })
      }
    },
    deactivate: {
      title: t("deactivate"),
      description: t("deactivateDescription"),
      submitLabel: t("deactivate"),
      tone: "destructive",
      requiresConfirmation: false,
      success: {
        title: t("memberDeactivated"),
        description: t("memberNoLongerHasAccess", { memberName: name })
      }
    },
    delete: {
      title: t("delete"),
      description: t("deleteDescription"),
      submitLabel: t("delete"),
      tone: "destructive",
      requiresConfirmation: true,
      success: {
        title: t("memberDeleted"),
        description: t("memberPermanentlyDeleted", { memberName: name })
      }
    },
    invite: {
      title: t("sendInvitationTo"),
      description: t("sendInvitationDescription"),
      submitLabel: t("sendInvitation"),
      tone: "default",
      requiresConfirmation: false,
      success: {
        title: t("invitationSent"),
        description: t("inviteSentDescription", { email })
      }
    },
    resetTwoFactor: {
      title: t("resetTwoFactorFor"),
      description: t("resetTwoFactorDescription"),
      submitLabel: t("resetTwoFactor"),
      tone: "destructive",
      requiresConfirmation: false,
      success: {
        title: t("twoFactorReset"),
        description: t("twoFactorResetDescription", { memberName: name })
      }
    },
    role: {
      title: t("manageRolesFor"),
      description: t("manageRolesDescription"),
      submitLabel: t("saveRoles"),
      tone: "default",
      requiresConfirmation: false,
      success: {
        title: t("roleUpdated"),
        description: t("roleUpdatedDescription", { memberName: name })
      }
    }
  }
}
