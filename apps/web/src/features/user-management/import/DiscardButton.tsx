import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import type { ImportPreviewProps, PreviewRow } from "./preview-rows"

/** Leaves a row out of the import, or takes it back in. */
export function DiscardButton({ row, onChange }: { row: PreviewRow } & Pick<ImportPreviewProps, "onChange">) {
  const t = useTranslations("Members")
  return (
    <Button
      type="button"
      size="xs"
      variant={row.discarded ? "outline" : "ghost"}
      onClick={() => onChange(row.row, { discarded: !row.discarded })}
    >
      {row.discarded ? t("restore") : t("discard")}
    </Button>
  )
}
