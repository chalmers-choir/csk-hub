import { type AssociationStatus, keepsHubAccess } from "@csk-hub/shared/features/user-management/association"
import { MoreHorizontalIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import type { UserAction } from "./mutations"

/** The actions that apply to a User as they are now. Only an deactivated User can be deleted. */
export function UserActionsMenu({
  userName,
  deactivated,
  hasPassword,
  twoFactorEnabled,
  onChangeStatus,
  associationStatus,
  onDetails,
  onAction
}: {
  userName: string
  deactivated: boolean
  hasPassword: boolean
  twoFactorEnabled: boolean
  onChangeStatus: () => void
  associationStatus: AssociationStatus | null
  onDetails: () => void
  onAction: (action: UserAction) => void
}) {
  const t = useTranslations("Members")

  return (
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
        <DropdownMenuItem onClick={onChangeStatus}>{t("changeStatus")}</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAction("role")}>{t("manageRoles")}</DropdownMenuItem>
        {!hasPassword ? (
          <DropdownMenuItem onClick={() => onAction("invite")}>{t("sendInvitation")}</DropdownMenuItem>
        ) : null}
        {twoFactorEnabled ? (
          <DropdownMenuItem onClick={() => onAction("resetTwoFactor")}>{t("resetTwoFactor")}</DropdownMenuItem>
        ) : null}
        {deactivated ? (
          <>
            <DropdownMenuItem className="text-warning focus:text-warning" onClick={() => onAction("reactivate")}>
              {t("reactivate")}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onAction("delete")}>
              {t("delete")}
            </DropdownMenuItem>
          </>
        ) : keepsHubAccess(associationStatus) ? null : (
          <DropdownMenuItem variant="destructive" onClick={() => onAction("deactivate")}>
            {t("deactivate")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
