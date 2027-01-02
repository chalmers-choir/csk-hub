import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useId } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"
import { cn } from "@/shared/utils"
import type { Conversation } from "../queries"

const VISIBLE_LIMIT = 5
const avatarButton = "flex items-center self-end gap-0.5 rounded-full text-xs text-muted-foreground"

function ReaderAvatars({ readers }: { readers: Conversation["receipts"] }) {
  return (
    <>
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
    </>
  )
}

/** Messenger-style read markers at each participant's latest read position. */
export function ReadReceipt({
  readers,
  group,
  details,
  expanded,
  onToggle
}: {
  readers: Conversation["receipts"]
  group: boolean
  details: Conversation["receipts"]
  expanded: boolean
  onToggle: () => void
}) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const names = format.list(readers.map(({ name }) => name))
  const detailsId = useId()
  const reduced = useReducedMotion()
  if (group)
    return (
      <div className="flex max-w-full flex-col items-end self-end">
        <button
          type="button"
          aria-label={readers.length ? t("readBy", { count: readers.length }) : t("showReadReceipts")}
          aria-expanded={expanded}
          aria-controls={detailsId}
          className={cn(
            avatarButton,
            "outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !readers.length && "sr-only focus-visible:not-sr-only"
          )}
          onClick={onToggle}
        >
          {readers.length ? <ReaderAvatars readers={readers} /> : t("showReadReceipts")}
        </button>
        <div id={detailsId} aria-hidden={!expanded} className="max-w-full">
          <AnimatePresence initial={false}>
            {expanded && details.length > 0 && (
              <motion.div
                initial={reduced ? false : { height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: reduced ? 0 : 0.18 }}
                className="overflow-hidden text-right text-[0.625rem] leading-tight break-words text-muted-foreground"
              >
                <p className="pt-1">{t("readByNames", { names: format.list(details.map(({ name }) => name)) })}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    )

  return (
    <Popover>
      <PopoverTrigger aria-label={t("read")} title={names} className={avatarButton}>
        <ReaderAvatars readers={readers} />
      </PopoverTrigger>
      <PopoverContent className="max-h-48 overflow-auto text-sm">{names}</PopoverContent>
    </Popover>
  )
}
