import { IMPORT_CELL_PROBLEMS } from "@csk-hub/shared/features/user-management/import/invitation"
import type { ImportColumn, OptionalImportColumn } from "@csk-hub/shared/features/user-management/import/schemas"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { cn } from "@/shared/utils"
import type { ImportReport } from "../mutations"
import type { CheckedRow, PreviewRow } from "./preview-rows"

export type RowChange = Partial<Pick<PreviewRow, ImportColumn | "discarded">>

/** The rows to invite, editable until they are sent, then what became of each. */
export function ImportPreviewTable({
  rows,
  optionalColumns,
  report,
  pending,
  onChange
}: {
  rows: CheckedRow[]
  optionalColumns: OptionalImportColumn[]
  report: ImportReport | undefined
  pending: boolean
  onChange: (row: number, change: RowChange) => void
}) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const rowStatus = useRowStatus(report)
  const columns: { key: ImportColumn; label: string }[] = [
    { key: "name", label: common("name") },
    { key: "email", label: common("email") },
    ...optionalColumns.map((key) => ({ key, label: t(`importColumns.${key}`) }))
  ]

  return (
    <div className="max-h-80 overflow-y-auto rounded-2xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("row")}</TableHead>
            {columns.map(({ key, label }) => (
              <TableHead key={key}>{label}</TableHead>
            ))}
            <TableHead>{common("status")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((user) => {
            const locked = pending || user.discarded || Boolean(report)
            const status = rowStatus(user)

            return (
              <TableRow key={user.row} className={user.discarded ? "opacity-50" : undefined}>
                <TableCell>{user.row}</TableCell>
                {columns.map(({ key, label }) => (
                  <TableCell key={key}>
                    <Input
                      aria-label={label}
                      value={user[key]}
                      disabled={locked}
                      className={key === "name" || key === "email" ? "min-w-36" : "w-20"}
                      onChange={(event) => onChange(user.row, { [key]: event.target.value })}
                    />
                  </TableCell>
                ))}
                <TableCell className={cn("min-w-40 whitespace-normal", status.className)}>{status.label}</TableCell>
                <TableCell className="text-right">
                  {report ? null : (
                    <Button
                      type="button"
                      size="xs"
                      variant={user.discarded ? "outline" : "ghost"}
                      onClick={() => onChange(user.row, { discarded: !user.discarded })}
                    >
                      {user.discarded ? t("restore") : t("discard")}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function useRowStatus(report: ImportReport | undefined) {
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

    if (discarded) return { label: t("discarded"), className: "text-muted-foreground" }
    if (report?.created.some(isRow)) return { label: t("sent"), className: "text-success" }
    if (report?.emailFailed.some(isRow)) return { label: t("createdInviteNotSent"), className: "text-warning" }

    const failure = report?.failed.find(isRow)
    if (failure) return { label: t(`importRowErrors.${failure.error}`), className: "text-destructive" }

    if (error) return { label: errorLabel(error), className: "text-destructive" }
    return { label: t("ready"), className: "text-success" }
  }
}
