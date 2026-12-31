import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, Outlet, useParams } from "@tanstack/react-router"
import { UserRoundIcon, UsersRoundIcon } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Reveal } from "@/shared/ui/Reveal"
import { Badge } from "@/shared/ui/base/badge"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { inboxQuery } from "../../queries"
import { formatMessageSentAt, messageAge } from "../message-timestamp"
import { StartConversationDialog } from "./start-conversation-dialog"

/**
 * From `md` up the inbox and the open conversation sit side by side, filling the height under the header, each pane
 * scrolling on its own. Below `md` they are separate screens: the inbox, or the conversation full screen.
 */
const layoutClass = "mx-auto flex w-full max-w-7xl md:min-h-0 md:flex-1 md:gap-6 md:px-6 md:pt-8 md:pb-6 lg:px-8"
const inboxClass =
  "mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8 sm:px-6 md:mx-0 md:w-80 md:shrink-0 md:overflow-y-auto md:p-0"

/** `/messages` and its children: the inbox, beside the conversation the child route shows. */
export function MessagesLayout() {
  const { data: conversations } = useSuspenseQuery(inboxQuery)
  const t = useTranslations("Messages")
  const format = useFormatter()
  const { conversationId: openConversationId } = useParams({ strict: false })
  const conversationOpen = openConversationId !== undefined

  return (
    <main className={layoutClass}>
      <section aria-labelledby="inbox-title" className={cn(inboxClass, conversationOpen && "max-md:hidden")}>
        <div className="flex min-h-8 items-center justify-between gap-2">
          <h1 id="inbox-title" className="font-heading text-2xl font-semibold">
            {t("title")}
          </h1>
          <StartConversationDialog />
        </div>
        {conversations.length ? (
          <ol className="grid grid-cols-1 gap-1.5" aria-label={t("conversations")}>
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
                        "block rounded-xl border bg-card px-3 py-2.5 transition-colors hover:bg-accent",
                        current && "border-primary/40 bg-accent",
                        unread && "border-(--nav-current)/60 shadow-(color:--nav-current)/20 shadow-[0_0_12px]"
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          role="img"
                          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
                          aria-label={t(conversation.kind === "group" ? "groupConversation" : "directConversation")}
                          title={t(conversation.kind === "group" ? "groupConversation" : "directConversation")}
                        >
                          {conversation.kind === "group" ? (
                            <UsersRoundIcon className="size-4" aria-hidden="true" />
                          ) : (
                            <UserRoundIcon className="size-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className={cn("truncate text-sm font-medium", unread && "font-semibold")}>
                              {conversation.otherMemberName ?? t("formerMember")}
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
                                "min-w-0 truncate text-xs text-muted-foreground sm:text-sm",
                                unread && "text-foreground"
                              )}
                            >
                              {conversation.preview ?? t("noMessages")}
                            </p>
                            {conversation.unreadCount ? (
                              <Badge className="h-4 min-w-4 px-1">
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
  return (
    <main className={layoutClass} aria-busy="true">
      <div className={inboxClass}>
        <div className="flex min-h-8 items-center justify-between gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="size-8 rounded-full" />
        </div>
        <div className="grid gap-1.5">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index} className="rounded-xl py-0">
              <CardContent className="flex items-center gap-2.5 px-3 py-2.5">
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-10" />
                  </div>
                  <Skeleton className="mt-1 h-3 w-3/4" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      <div className="hidden flex-1 rounded-xl border bg-card md:block" />
    </main>
  )
}
