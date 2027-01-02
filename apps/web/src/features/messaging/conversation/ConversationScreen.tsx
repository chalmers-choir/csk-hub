import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { UserRoundXIcon, UsersRoundIcon } from "lucide-react"
import { Fragment, useEffect, useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller
} from "@/shared/ui/base/message-scroller"
import type { MessageFieldHandle } from "../composer/MessageField"
import { usePendingMessages } from "../pending-messages"
import { type Conversation, conversationQuery } from "../queries"
import { ConversationIntro } from "./ConversationIntro"
import { ConversationTopBar } from "./ConversationTopBar"
import { JumpToMessage } from "./JumpToMessage"
import { composerClass, paneClass, screenClass, timelineTopClass } from "./layout-classes"
import { MessageBubble } from "./MessageBubble"
import { MessageComposer } from "./MessageComposer"
import { PendingMessageBubble } from "./PendingMessageBubble"
import { ReadMarker } from "./ReadMarker"
import { receiptPositions } from "./receipts"
import { getMessageLayout } from "./timeline-layout"
import { TimelineBreak } from "./TimelineBreak"
import { createMessageCalendarDayKey } from "./timestamp"
import { TypingIndicator } from "./TypingIndicator"
import { useLoadOlderNearTop } from "./use-load-older-near-top"
import { useSwipeTimestamps } from "./use-swipe-timestamps"
import { useVisibleViewport } from "@/shared/hooks/use-visible-viewport"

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
  const pending = usePendingMessages(conversation)
  const [newSend, setNewSend] = useState<string>()
  const consumeArrival = (key: string) => setNewSend((current) => (current === key ? undefined : current))
  const timeline = [...conversation.messages, ...pending]
  const layout = getMessageLayout(timeline, createMessageCalendarDayKey(timeZone))
  const [reply, setReply] = useState<number>()
  const composer = useRef<MessageFieldHandle>(null)
  const replyTo = (sequence: number) => {
    setReply(sequence)
    composer.current?.focus()
  }
  const receipts = receiptPositions(conversation)
  const memberImages = new Map(conversation.members.map(({ id, image }) => [id, image]))
  const first = timeline[0]
  const screen = useRef<HTMLElement>(null)
  useVisibleViewport(screen)

  const older = { hasOlder, isFetching, failed: loadOlderFailed, loadOlder }
  const [jumpTarget, setJumpTarget] = useState<number>()
  const jumpTo = (sequence: number) => {
    setJumpTarget(sequence)
    if (loadOlderFailed) void loadOlder()
  }

  const timelineContent = useRef<HTMLDivElement>(null)
  const suppressClickRef = useSwipeTimestamps(timelineContent)
  const timelineTop = useRef<HTMLDivElement>(null)
  useLoadOlderNearTop(timelineTop, older)

  return (
    <section ref={screen} aria-labelledby="conversation-title" className={screenClass} data-full-screen="">
      <ConversationTopBar conversationId={conversationId} conversation={conversation} />
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller className={paneClass}>
          {/* One pixel of overflow lets short threads bounce inside the list without moving the page.
              Avoid a mask on phones because it makes iOS repaint the entire pane every frame. */}
          <MessageScrollerViewport
            aria-label={t("title")}
            className="relative overflow-x-hidden after:absolute after:top-full after:size-px max-md:mask-none"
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
                <FieldError className="mt-2 self-center text-center">{t("loadOlderFailed")}</FieldError>
              ) : null}
              {!hasOlder && (conversation.kind === "group" || !first) ? (
                <ConversationIntro conversation={conversation} empty={!first} />
              ) : null}
              {first ? <TimelineBreak item={first} layout={layout[0]} /> : null}
            </div>
            <MessageScrollerContent
              ref={timelineContent}
              className="group/timeline gap-0 px-2 pb-4 md:px-3"
              onClickCapture={(event) => {
                if (!suppressClickRef.current || event.detail === 0) return
                suppressClickRef.current = false
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              {conversation.messages.map((item, index) => {
                const itemLayout = layout[index]
                return (
                  <Fragment key={item.id}>
                    {index > 0 ? <TimelineBreak item={item} layout={itemLayout} /> : null}
                    {/* No scrollAnchor: the scroller would pin an anchor to the top and pad empty space below it. */}
                    <MessageScrollerItem messageId={item.id} className="pt-0.5">
                      <MessageBubble
                        message={item}
                        conversation={conversation}
                        readers={receipts.get(item.sequence)}
                        onJump={jumpTo}
                        onReply={conversation.canSend ? () => replyTo(item.sequence) : undefined}
                        showsAuthor={conversation.kind === "group" && itemLayout.startsNewGroup && !item.isOwnMessage}
                        showsAvatar={!item.isOwnMessage && itemLayout.endsGroup}
                        showQuickReaction={
                          index === conversation.messages.length - 1 && !item.isOwnMessage && conversation.canSend
                        }
                        authorImage={
                          conversation.kind === "direct"
                            ? conversation.otherMemberImage
                            : item.authorUserId
                              ? (memberImages.get(item.authorUserId) ?? null)
                              : null
                        }
                      />
                    </MessageScrollerItem>
                  </Fragment>
                )
              })}
              {pending.map((item, index) => {
                const position = conversation.messages.length + index
                return (
                  <Fragment key={item.idempotencyKey}>
                    {position > 0 ? <TimelineBreak item={item} layout={layout[position]} /> : null}
                    <MessageScrollerItem messageId={item.idempotencyKey} className="pt-0.5">
                      <PendingMessageBubble
                        message={item}
                        conversationId={conversationId}
                        onJump={jumpTo}
                        animateArrival={item.idempotencyKey === newSend}
                        consumeArrival={() => consumeArrival(item.idempotencyKey)}
                      />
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
        <FollowSentMessage newest={pending.at(-1)?.idempotencyKey} />
        <JumpToMessage
          sequence={jumpTarget}
          messages={conversation.messages}
          older={older}
          onDone={() => setJumpTarget(undefined)}
        />
        <div className={composerClass}>
          {conversation.canSend ? null : <ClosedNotice kind={conversation.kind} />}
          {conversation.canSend && <TypingIndicator conversation={conversation} />}
          <MessageComposer
            conversationId={conversationId}
            readOnly={!conversation.canSend}
            typingEnabled={conversation.kind === "group" || conversation.newestSequence > 0}
            reply={conversation.messages.find((item) => item.sequence === reply)}
            otherMemberName={conversation.kind === "direct" ? conversation.otherMemberName : null}
            clearReply={() => setReply(undefined)}
            fieldRef={composer}
            onLocalSend={setNewSend}
          />
        </div>
      </MessageScrollerProvider>
    </section>
  )
}

/** Why nobody can write here any more. */
function ClosedNotice({ kind }: { kind: Conversation["kind"] }) {
  const t = useTranslations("Messages")
  const Icon = kind === "group" ? UsersRoundIcon : UserRoundXIcon

  return (
    <p className="mb-2 flex items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/50 px-4 py-2.5 text-center text-sm text-muted-foreground">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {t(kind === "group" ? "leftGroup" : "otherMemberDeactivated")}
    </p>
  )
}

/** Scrolls to each Message the member sends. */
function FollowSentMessage({ newest }: { newest?: string }) {
  const { scrollToEnd } = useMessageScroller()
  useEffect(() => {
    if (newest) scrollToEnd({ behavior: "smooth" })
  }, [newest, scrollToEnd])
  return null
}
