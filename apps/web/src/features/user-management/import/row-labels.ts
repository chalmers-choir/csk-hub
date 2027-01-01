import { IMPORT_CELL_PROBLEMS } from "@csk-hub/shared/features/user-management/import/invitation"
import type { ImportColumn, OptionalImportColumn } from "@csk-hub/shared/features/user-management/import/schemas"
import { BanIcon, CircleAlertIcon, CircleCheckIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import type { ImportReport } from "../mutations"
import type { CheckedRow } from "./preview-rows"

/** The columns to show: the required ones, then those of the optional ones the file has. */
export function useImportColumns(optionalColumns: OptionalImportColumn[]): { key: ImportColumn; label: string }[] {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  return [
    { key: "name", label: common("name") },
    { key: "email", label: common("email") },
    ...optionalColumns.map((key) => ({ key, label: t(`importColumns.${key}`) }))
  ]
}

/** What became of a row, or what will. */
export function useRowStatus(report: ImportReport | undefined) {
  const t = useTranslations("Members")
  const validationMessage = useValidationMessage()

  function errorLabel(error: string) {
    if (error === "email-exists") return t("emailExists")
    if (error === "email-repeated") return t("emailRepeated")
    const problem = IMPORT_CELL_PROBLEMS.find((known) => known === error)
    return problem ? t(`importCellProblems.${problem}`) : validationMessage(error)
  }

  return ({ row, discarded, error }: CheckedRow) => {
    const isRow = (item: { row: number }) => item.row === row

    if (discarded) return { label: t("discarded"), Icon: BanIcon, className: "text-muted-foreground" }
    if (report?.created.some(isRow)) return { label: t("sent"), Icon: CircleCheckIcon, className: "text-success" }
    if (report?.emailFailed.some(isRow))
      return { label: t("createdInviteNotSent"), Icon: CircleAlertIcon, className: "text-warning" }

    const failure = report?.failed.find(isRow)
    if (failure)
      return { label: t(`importRowErrors.${failure.error}`), Icon: CircleAlertIcon, className: "text-destructive" }

    if (error) return { label: errorLabel(error), Icon: CircleAlertIcon, className: "text-destructive" }
    return { label: t("ready"), Icon: CircleCheckIcon, className: "text-success" }
  }
}
