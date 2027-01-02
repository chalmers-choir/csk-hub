import { useFormatter } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"
import { formatMessageSentAt } from "../message-timestamp"
import type { MessageLayout } from "./timeline-layout"
import { formatMessageDay, formatMessageTime } from "./timestamp"

/** What comes before a Message: a new day, a time after a long pause, or room for a new sender. */
export function TimelineBreak({ item, layout }: { item: { sentAt: Date }; layout: MessageLayout }) {
  const format = useFormatter()
  if (!layout.startsNewGroup) return null
  // A date divider carries the time on the same line; a time on its own sits above the Message.
  const standaloneTime = layout.showsTimeSeparator && !layout.showsDayDivider
  return (
    <div className={cn("flex flex-col", !standaloneTime && "pb-1.5")}>
      {layout.showsDayDivider ? (
        <div data-day-divider="" className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <time dateTime={item.sentAt.toISOString()} title={format.dateTime(item.sentAt, { dateStyle: "medium" })}>
              {formatMessageDay(format, item.sentAt)}
            </time>
            {layout.showsTimeSeparator ? (
              <>
                <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-current opacity-60" />
                <time dateTime={item.sentAt.toISOString()} title={formatMessageSentAt(format, item.sentAt)}>
                  {formatMessageTime(format, item.sentAt)}
                </time>
              </>
            ) : null}
          </span>
          <div className="h-px flex-1 bg-border" />
        </div>
      ) : null}
      {standaloneTime ? (
        <time
          className="mb-3 mt-6 self-center text-xs text-muted-foreground"
          dateTime={item.sentAt.toISOString()}
          title={formatMessageSentAt(format, item.sentAt)}
        >
          {formatMessageTime(format, item.sentAt)}
        </time>
      ) : null}
    </div>
  )
}
