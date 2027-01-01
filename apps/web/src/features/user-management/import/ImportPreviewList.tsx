import { InputField } from "@/shared/forms/Fields"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/shared/ui/base/accordion"
import { cn } from "@/shared/utils"
import { DiscardButton } from "./DiscardButton"
import type { ImportPreviewProps } from "./preview-rows"
import { useImportColumns, useRowStatus } from "./row-labels"

/** A list of names and where each sings, opening to the rest of the row. */
export function ImportPreviewList({ rows, optionalColumns, report, pending, onChange }: ImportPreviewProps) {
  const columns = useImportColumns(optionalColumns)
  const rowStatus = useRowStatus(report)

  return (
    <Accordion>
      {rows.map((user) => {
        const locked = pending || user.discarded || Boolean(report)
        const { Icon, label: status, className } = rowStatus(user)

        return (
          <AccordionItem key={user.row} value={user.row} className={user.discarded ? "opacity-50" : undefined}>
            <AccordionTrigger className="items-center gap-3 px-4 py-3">
              <Icon aria-label={status} className={cn("size-4 shrink-0", className)} />
              <span className="min-w-0 flex-1 truncate">{user.name || user.email || user.row}</span>
              <span className="text-muted-foreground">{user.section}</span>
            </AccordionTrigger>
            <AccordionContent className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <span className={className}>{status}</span>
                {report ? null : <DiscardButton row={user} onChange={onChange} />}
              </div>
              {columns.map(({ key, label }) => (
                <InputField
                  key={key}
                  label={label}
                  value={user[key]}
                  disabled={locked}
                  onChange={(event) => onChange(user.row, { [key]: event.target.value })}
                />
              ))}
            </AccordionContent>
          </AccordionItem>
        )
      })}
    </Accordion>
  )
}
