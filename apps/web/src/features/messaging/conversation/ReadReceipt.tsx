import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"

/** Under the latest own Message that someone has read. A Group Conversation says how many, and who on request. */
export function ReadReceipt({ readers, group }: { readers: string[]; group: boolean }) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  if (!group) return <p className="self-end text-xs text-muted-foreground">{t("read")}</p>
  return (
    <Popover>
      <PopoverTrigger className="self-end text-xs text-muted-foreground underline-offset-2 hover:underline">
        {t("readBy", { count: readers.length })}
      </PopoverTrigger>
      <PopoverContent className="max-h-48 overflow-auto text-sm">{format.list(readers)}</PopoverContent>
    </Popover>
  )
}
