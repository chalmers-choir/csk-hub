import { useTranslations } from "@/core/i18n/translations"
import { Input } from "@/shared/ui/base/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { cn } from "@/shared/utils"
import { DiscardButton } from "./DiscardButton"
import type { ImportPreviewProps } from "./preview-rows"
import { useImportColumns, useRowStatus } from "./row-labels"

export function ImportPreviewTable({ rows, optionalColumns, report, pending, onChange }: ImportPreviewProps) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const columns = useImportColumns(optionalColumns)
  const rowStatus = useRowStatus(report)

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
                  {report ? null : <DiscardButton row={user} onChange={onChange} />}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
