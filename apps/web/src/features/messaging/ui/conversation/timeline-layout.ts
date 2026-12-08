const GROUP_BREAK_MS = 5 * 60 * 1000
const TIME_SEPARATOR_MS = 60 * 60 * 1000

type MessageLayoutInput = {
  sentAt: Date
  isOwnMessage: boolean
  authorUserId: string | null
}

export type MessageLayout = {
  startsNewGroup: boolean
  showsDayDivider: boolean
  showsTimeSeparator: boolean
}

function isSameCalendarDay(first: Date, second: Date, calendarDay: (sentAt: Date) => string) {
  return calendarDay(first) === calendarDay(second)
}

export function getMessageLayout(
  messages: MessageLayoutInput[],
  calendarDay: (sentAt: Date) => string
): MessageLayout[] {
  // Once the Conversation spans more than one date, every date divider also carries its time, for clarity.
  const spansDates = new Set(messages.map((message) => calendarDay(message.sentAt))).size > 1

  return messages.map((message, index) => {
    const previous = messages[index - 1]

    if (!previous) return { startsNewGroup: true, showsDayDivider: true, showsTimeSeparator: spansDates }

    const elapsed = message.sentAt.getTime() - previous.sentAt.getTime()
    const showsDayDivider = !isSameCalendarDay(message.sentAt, previous.sentAt, calendarDay)

    return {
      startsNewGroup:
        showsDayDivider ||
        previous.isOwnMessage !== message.isOwnMessage ||
        previous.authorUserId == null ||
        message.authorUserId == null ||
        previous.authorUserId !== message.authorUserId ||
        elapsed >= GROUP_BREAK_MS,
      showsDayDivider,
      showsTimeSeparator: showsDayDivider ? spansDates : elapsed >= TIME_SEPARATOR_MS
    }
  })
}
