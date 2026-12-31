import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronLeftIcon, UserRoundXIcon, UsersRoundIcon } from "lucide-react"
import { Fragment, useEffect, useRef } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Message, MessageContent } from "@/shared/ui/base/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller
} from "@/shared/ui/base/message-scroller"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { cn } from "@/shared/utils"
import { conversationQuery } from "../../queries"
import { formatMessageSentAt } from "../message-timestamp"
import { GroupControls } from "./group-controls"
import { MessageComposer } from "./message-composer"
import { ReadMarker } from "./ReadMarker"
import { getMessageLayout, type MessageLayout } from "./timeline-layout"
import { createMessageCalendarDayKey, formatMessageDay, formatMessageTime } from "./timestamp"
import { useLoadOlderNearTop } from "./use-load-older-near-top"
import { useVisibleViewport } from "./use-visible-viewport"

/**
 * Below `md` the conversation takes the whole visible screen, as a chat app does: `data-full-screen` hides the app's
 * header and quick-access bar, the messages scroll under a floating back button and name, and the composer sits at the
 * foot, just above the keyboard while it is open (`useVisibleViewport`). From `md` up it is the pane beside the inbox
 * (`MessagesLayout`): a title bar, the messages and the composer.
 */
const screenClass =
  "flex w-full flex-col max-md:fixed max-md:inset-x-0 max-md:top-(--viewport-top) max-md:h-(--viewport-height) max-md:[--viewport-height:100dvh] max-md:[--viewport-top:0px] md:min-h-0 md:min-w-0 md:flex-1 md:overflow-hidden md:rounded-xl md:border md:bg-card"
/** On phones the back button, the name and the group controls float in a row over the messages. */
const topBarClass =
  "max-md:absolute max-md:inset-x-0 max-md:top-0 max-md:z-10 max-md:grid max-md:grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:pt-[max(0.5rem,env(safe-area-inset-top))] md:flex md:flex-wrap md:items-center md:border-b md:h-14 md:px-4"
/** Glass without its top-down sheen, which looked off on these small discs. */
const floatingClass = "max-md:glass max-md:relative max-md:rounded-full max-md:bg-background/60 max-md:before:hidden"
/** On phones the whole pill, avatar and name, is the link to the member's profile. */
const titlePillClass = cn(floatingClass, "flex min-w-0 items-center gap-2 max-md:h-10 max-md:pr-3.5 max-md:pl-2")
/** Above the Messages: the load-older button and the first day. On phones it clears the floating top bar. */
const timelineTopClass = "flex flex-col px-4 pt-4 max-md:pt-[calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)]"
/** The home indicator's room below the composer, dropped while typing: on a phone the keyboard then covers it. */
const composerClass =
  "max-md:px-3 max-md:pt-2 max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))] max-md:has-[textarea:focus]:pb-2 md:px-4 md:pb-4"
const paneClass = "min-h-0 flex-1"

export function ConversationScreen({ conversationId }: { conversationId: string }) {
  const {
    data: conversation,
    hasNextPage: hasOlder,
    fetchNextPage: loadOlder,
    isFetchingNextPage: loadingOlder,
    isFetching,
    // Loaded Messages stay on screen when older ones fail, so the error boundary never sees it.
    isFetchNextPageError: loadOlderFailed
  } = useSuspenseInfiniteQuery(conversationQuery(conversationId))
  const t = useTranslations("Messages")
  const format = useFormatter()
  const layout = getMessageLayout(conversation.messages, createMessageCalendarDayKey(timeZone))
  const first = conversation.messages[0]
  const screen = useRef<HTMLElement>(null)
  useVisibleViewport(screen)
  const timelineTop = useRef<HTMLDivElement>(null)
  useLoadOlderNearTop(timelineTop, { hasOlder, isFetching, failed: loadOlderFailed, loadOlder })
  const title = conversation.otherMemberName ?? t("formerMember")
  const titleContent = (
    <>
      {conversation.kind === "direct" ? (
        <MemberAvatar small name={title} image={conversation.otherMemberImage} />
      ) : null}
      <span className="truncate">{title}</span>
    </>
  )
  return (
    <section ref={screen} aria-labelledby="conversation-title" className={screenClass} data-full-screen="">
      <div className={topBarClass}>
        <Link
          to="/messages"
          aria-label={t("backToInbox")}
          title={t("backToInbox")}
          className={cn(floatingClass, "flex size-10 items-center justify-center text-muted-foreground md:hidden")}
        >
          <ChevronLeftIcon className="size-5" aria-hidden="true" />
        </Link>
        <div className="max-md:contents md:flex md:w-full md:min-w-0 md:items-center md:justify-between md:gap-3">
          <h2
            id="conversation-title"
            className={cn(
              "min-w-0 font-heading font-semibold md:text-lg",
              "max-md:col-start-2 max-md:max-w-full max-md:justify-self-center max-md:text-xs"
            )}
          >
            {conversation.kind === "direct" && conversation.otherMemberProfileId ? (
              <Link
                to="/members/$memberId"
                params={{ memberId: conversation.otherMemberProfileId }}
                className={cn(titlePillClass, "md:hover:underline")}
              >
                {titleContent}
              </Link>
            ) : (
              <span className={titlePillClass}>{titleContent}</span>
            )}
          </h2>
          {conversation.kind === "group" && conversation.canSend ? (
            <div className={cn(floatingClass, "max-md:flex max-md:size-10 max-md:items-center max-md:justify-center")}>
              <GroupControls
                conversationId={conversationId}
                name={conversation.otherMemberName ?? ""}
                members={conversation.members}
              />
            </div>
          ) : null}
        </div>
      </div>
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller className={paneClass}>
          {/* One pixel of overflow lets short threads bounce inside the list without moving the page.
              Avoid a mask on phones because it makes iOS repaint the entire pane every frame. */}
          <MessageScrollerViewport
            aria-label={t("title")}
            className="relative after:absolute after:top-full after:size-px max-md:mask-none"
          >
            {/*
             * The scroller keeps its first item in place when older Messages load above it, so each
             * item holds only its Message: the button, the first day and the breaks between Messages
             * sit outside the items, and a break that goes away cannot move the Message below it.
             */}
            <div ref={timelineTop} className={timelineTopClass}>
              {hasOlder ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-center"
                  disabled={loadingOlder}
                  aria-busy={loadingOlder}
                  onClick={() => void loadOlder()}
                >
                  {t("loadOlder")}
                </Button>
              ) : null}
              {loadOlderFailed && !loadingOlder ? (
                <p role="alert" className="mt-2 self-center text-center text-sm text-destructive">
                  {t("loadOlderFailed")}
                </p>
              ) : null}
              {first ? <TimelineBreak item={first} layout={layout[0]} /> : null}
            </div>
            <MessageScrollerContent className="gap-0 px-4 pb-4">
              {!first ? <p className="text-sm text-muted-foreground">{t("noMessages")}</p> : null}
              {conversation.messages.map((item, index) => {
                const itemLayout = layout[index]
                return (
                  <Fragment key={item.id}>
                    {index > 0 ? <TimelineBreak item={item} layout={itemLayout} /> : null}
                    {/* No scrollAnchor: the scroller would pin an anchor to the top and pad empty space below it. */}
                    <MessageScrollerItem messageId={item.id} className="pt-1">
                      <Message align={item.isOwnMessage ? "end" : "start"}>
                        <MessageContent className="w-fit! max-w-[85%]">
                          {conversation.kind === "group" && itemLayout.startsNewGroup && !item.isOwnMessage ? (
                            <p className="text-xs text-muted-foreground">{item.authorName ?? t("formerMember")}</p>
                          ) : null}
                          <div
                            className="w-fit max-w-full self-start rounded-2xl border bg-muted px-3.5 py-2.5 group-data-[align=end]/message:self-end group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground"
                            title={formatMessageSentAt(format, item.sentAt)}
                          >
                            <p className="whitespace-pre-wrap wrap-break-word">{item.text}</p>
                          </div>
                          <time className="sr-only" dateTime={item.sentAt.toISOString()}>
                            {t("sentAt", { date: formatMessageSentAt(format, item.sentAt) })}
                          </time>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  </Fragment>
                )
              })}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
        <ReadMarker
          conversationId={conversationId}
          sequence={conversation.newestSequence}
          token={conversation.readToken}
        />
        <FollowOwnMessage
          sequence={conversation.newestSequence}
          own={conversation.messages.at(-1)?.isOwnMessage ?? false}
        />
        <div className={composerClass}>
          {conversation.canSend ? null : (
            <p className="mb-2 flex items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/50 px-4 py-2.5 text-center text-sm text-muted-foreground">
              {conversation.kind === "group" ? (
                <UsersRoundIcon className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <UserRoundXIcon className="size-4 shrink-0" aria-hidden="true" />
              )}
              {t(conversation.kind === "group" ? "leftGroup" : "otherMemberInactive")}
            </p>
          )}
          <MessageComposer conversationId={conversationId} readOnly={!conversation.canSend} />
        </div>
      </MessageScrollerProvider>
    </section>
  )
}

/** What comes before a Message: a new day, a time after a long pause, or room for a new sender. */
function TimelineBreak({ item, layout }: { item: { sentAt: Date }; layout: MessageLayout }) {
  const format = useFormatter()
  if (!layout.startsNewGroup) return null
  // A date divider carries the time on the same line; a time on its own sits above the Message.
  const standaloneTime = layout.showsTimeSeparator && !layout.showsDayDivider
  return (
    <div className={cn("flex flex-col", !standaloneTime && "pb-2")}>
      {layout.showsDayDivider ? (
        <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <time dateTime={item.sentAt.toISOString()}>{formatMessageDay(format, item.sentAt)}</time>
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

/**
 * Scrolls to a Message the member sent once it is on the page. The send finishes before the conversation is read
 * again, so the composer cannot scroll to it then.
 */
function FollowOwnMessage({ sequence, own }: { sequence: number; own: boolean }) {
  const { scrollToEnd } = useMessageScroller()
  const shown = useRef(sequence)
  useEffect(() => {
    const arrived = sequence > shown.current
    shown.current = sequence
    if (arrived && own) scrollToEnd({ behavior: "smooth" })
  }, [sequence, own, scrollToEnd])
  return null
}

export function ConversationScreenSkeleton() {
  return (
    <section className={screenClass} data-full-screen="" aria-busy="true">
      <div className={topBarClass}>
        <div className={cn(floatingClass, "flex size-10 items-center justify-center md:hidden")} aria-hidden="true">
          <ChevronLeftIcon className="size-5 text-muted-foreground" />
        </div>
        <div className={cn(titlePillClass, "max-md:col-start-2 max-md:justify-self-center")} aria-hidden="true">
          <Skeleton className="size-6 shrink-0 rounded-full" />
          <Skeleton className="h-3.5 w-24 rounded-md md:h-4 md:w-36" />
        </div>
      </div>
      <div className={cn(paneClass, "relative overflow-hidden", timelineTopClass)} aria-hidden="true">
        <div className="mt-auto flex min-h-0 flex-col justify-end gap-3 pb-4">
          <div className="my-3 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <Skeleton className="h-3 w-28 rounded-md" />
            <span className="h-px flex-1 bg-border" />
          </div>
          <Skeleton className="h-10 w-2/5 max-w-56 shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-14 w-3/4 max-w-sm shrink-0 self-end rounded-2xl bg-primary/15" />
          <Skeleton className="h-10 w-1/2 max-w-64 shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-16 w-4/5 max-w-sm shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-10 w-2/5 max-w-56 shrink-0 self-end rounded-2xl bg-primary/15" />
          <Skeleton className="h-10 w-1/2 max-w-64 shrink-0 self-start rounded-2xl" />
        </div>
      </div>
      <div className={composerClass} aria-hidden="true">
        <div className="relative h-16 w-full rounded-2xl bg-input/50 max-md:h-11 max-md:rounded-[1.375rem]">
          <Skeleton className="absolute top-3.5 left-3 h-3 w-28 rounded-md" />
          <Skeleton className="absolute right-3 bottom-3 size-8 rounded-full bg-primary/20 max-md:right-1.5 max-md:bottom-1.5" />
        </div>
      </div>
    </section>
  )
}
