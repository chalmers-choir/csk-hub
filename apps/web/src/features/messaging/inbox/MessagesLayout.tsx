import { MessagePreview } from "@/features/references"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, Outlet, useLocation, useParams } from "@tanstack/react-router"
import { UserRoundIcon, UsersRoundIcon } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useOnlineMembers, WithOnlineIndicator } from "@/core/realtime/OnlineIndicator"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Reveal } from "@/shared/ui/Reveal"
import { Badge } from "@/shared/ui/base/badge"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { cn } from "@/shared/utils"
import { inboxQuery } from "../queries"
import { formatMessageSentAt, messageAge } from "../message-timestamp"
import { ConversationScreenSkeleton } from "../conversation/ConversationScreenSkeleton"
import { StartConversationDialog } from "./StartConversationDialog"

/**
 * From `md` up the inbox and the open conversation sit side by side, filling the height under the header, each pane
 * scrolling on its own. Below `md` they are separate screens: the inbox, or the conversation full screen.
 */
const layoutClass = "mx-auto flex w-full max-w-7xl md:min-h-0 md:flex-1 md:gap-6 md:px-6 md:pt-8 md:pb-6 lg:px-8"
const inboxClass =
  "mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8 sm:px-6 md:mx-0 md:w-80 md:shrink-0 md:overflow-y-auto md:p-0"
const rowsClass = "grid grid-cols-1 gap-2"
const rowClass = "block rounded-xl border bg-card px-3 py-3"
const rowContentClass = "flex items-center gap-3"
const iconClass = "flex size-10 shrink-0 items-center justify-center rounded-full"

/** `/messages` and its children: the inbox, beside the conversation the child route shows. */
export function MessagesLayout() {
  const { data: conversations } = useSuspenseQuery(inboxQuery)
  const t = useTranslations("Messages")
  const isOnline = useOnlineMembers(conversations.map((item) => item.otherMemberProfileId))
  const format = useFormatter()
  const { conversationId: openConversationId } = useParams({ strict: false })
  const conversationOpen = openConversationId !== undefined

  return (
    <main className={layoutClass}>
      <section
        data-page-scroll-target=""
        aria-labelledby="inbox-title"
        className={cn(inboxClass, conversationOpen && "max-md:hidden")}
      >
        <ListToolbar className="gap-4">
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h1 id="inbox-title" className="font-heading text-2xl font-semibold">
              {t("title")}
            </h1>
            <StartConversationDialog />
          </div>
        </ListToolbar>
        {conversations.length ? (
          <ol className={rowsClass} aria-label={t("conversations")}>
            {conversations.map((conversation, order) => {
              const current = conversation.id === openConversationId
              // An unread conversation stands out as in a phone's chat app: bold name, full-contrast preview, a count.
              const unread = Boolean(conversation.unreadCount)
              return (
                <li key={conversation.id}>
                  <Reveal order={order}>
                    <Link
                      to="/messages/$conversationId"
                      params={{ conversationId: conversation.id }}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        rowClass,
                        "transition-colors hover:bg-accent",
                        current && "border-primary/40 bg-accent",
                        unread && "border-(--nav-current)/60 shadow-(color:--nav-current)/20 shadow-[0_0_12px]"
                      )}
                    >
                      <div className={rowContentClass}>
                        <WithOnlineIndicator online={isOnline(conversation.otherMemberProfileId)}>
                          {conversation.kind === "direct" && conversation.otherMemberName ? (
                            <MemberAvatar
                              name={conversation.otherMemberName}
                              image={conversation.otherMemberImage}
                              className="size-10"
                            />
                          ) : (
                            <span
                              role="img"
                              className={cn(iconClass, "bg-muted text-muted-foreground")}
                              aria-label={t(conversation.kind === "group" ? "groupConversation" : "directConversation")}
                              title={t(conversation.kind === "group" ? "groupConversation" : "directConversation")}
                            >
                              {conversation.kind === "group" ? (
                                <UsersRoundIcon className="size-5" aria-hidden="true" />
                              ) : (
                                <UserRoundIcon className="size-5" aria-hidden="true" />
                              )}
                            </span>
                          )}
                        </WithOnlineIndicator>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className={cn("truncate text-base leading-5 font-medium", unread && "font-semibold")}>
                              {conversation.otherMemberName ?? t("erasedMember")}
                            </p>
                            <time
                              className={cn(
                                "shrink-0 text-xs text-muted-foreground",
                                unread && "font-medium text-(--nav-current)"
                              )}
                              dateTime={conversation.sentAt.toISOString()}
                              title={formatMessageSentAt(format, conversation.sentAt)}
                            >
                              <SentAgo sentAt={conversation.sentAt} />
                            </time>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p
                              className={cn(
                                "min-w-0 flex-1 truncate text-sm leading-5 text-muted-foreground",
                                unread && "text-foreground"
                              )}
                            >
                              {conversation.preview ? <MessagePreview text={conversation.preview} /> : t("noMessages")}
                            </p>
                            {conversation.unreadCount ? (
                              <Badge className="h-5 min-w-5 px-1.5">
                                <span aria-hidden="true">{conversation.unreadCount}</span>
                                <span className="sr-only">{t("unread", { count: conversation.unreadCount })}</span>
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </Link>
                  </Reveal>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        )}
      </section>
      <Outlet />
    </main>
  )
}

/** How long ago the last Message was sent: "now", then minutes, hours, days, weeks or years. */
function SentAgo({ sentAt }: { sentAt: Date }) {
  const t = useTranslations("Messages")
  const age = messageAge(sentAt, new Date())
  switch (age.unit) {
    case "now":
      return t("ageNow")
    case "minutes":
      return t("ageMinutes", { count: age.count })
    case "hours":
      return t("ageHours", { count: age.count })
    case "days":
      return t("ageDays", { count: age.count })
    case "weeks":
      return t("ageWeeks", { count: age.count })
    case "years":
      return t("ageYears", { count: age.count })
  }
}

/** `/messages` itself: from `md` up the pane beside the inbox asks for a conversation. */
export function NoConversationChosen() {
  const t = useTranslations("Messages")
  return (
    <div className="hidden flex-1 items-center justify-center rounded-xl border bg-card text-sm text-muted-foreground md:flex">
      {t("chooseConversation")}
    </div>
  )
}

export function MessagesScreenSkeleton() {
  const t = useTranslations("Messages")
  // A direct link to a conversation can suspend this parent as well as the child. Do not flash the
  // mobile inbox (and navigation bars) while that conversation is loading.
  const conversationOpen = useLocation({
    select: (location) => location.pathname.startsWith("/messages/") && location.pathname !== "/messages/"
  })
  return (
    <main className={layoutClass} aria-busy="true">
      <div className={cn(inboxClass, conversationOpen && "max-md:hidden")}>
        <ListToolbar className="gap-4">
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
            <Skeleton className="size-8 rounded-full" />
          </div>
        </ListToolbar>
        <div className={rowsClass} aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={rowClass}>
              <div className={rowContentClass}>
                <Skeleton className={iconClass} />
                <div className="min-w-0 flex-1">
                  <div className="flex h-5 items-center justify-between gap-2">
                    <Skeleton className={cn("h-4 rounded-md", index % 3 === 0 ? "w-32" : "w-24")} />
                    <Skeleton className="h-3 w-10 shrink-0 rounded-md" />
                  </div>
                  <div className="mt-0.5 flex h-5 items-center justify-between gap-2">
                    <Skeleton className={cn("h-3.5 rounded-md", index % 2 === 0 ? "w-4/5" : "w-2/3")} />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {conversationOpen ? <ConversationScreenSkeleton /> : <NoConversationChosen />}
    </main>
  )
}
