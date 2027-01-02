import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"
import type { Conversation } from "../queries"

const VISIBLE_LIMIT = 5

/** Messenger-style read markers at each participant's latest read position. */
export function ReadReceipt({ readers, group }: { readers: Conversation["receipts"]; group: boolean }) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const names = format.list(readers.map(({ name }) => name))
  const title = group ? t("readBy", { count: readers.length }) : t("read")
  return (
    <Popover>
      <PopoverTrigger
        aria-label={title}
        title={names}
        className="flex items-center self-end gap-0.5 rounded-full text-xs text-muted-foreground"
      >
        {readers.slice(0, VISIBLE_LIMIT).map(({ id, name, image }) => (
          <MemberAvatar
            key={id}
            name={name}
            image={image}
            small
            className="size-4 [&_[data-slot=avatar-fallback]]:text-[7px]"
          />
        ))}
        {readers.length > VISIBLE_LIMIT ? <span>{`+${readers.length - VISIBLE_LIMIT}`}</span> : null}
      </PopoverTrigger>
      <PopoverContent className="max-h-48 overflow-auto text-sm">{names}</PopoverContent>
    </Popover>
  )
}
