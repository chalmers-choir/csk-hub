import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { conversationFromInbox } from "../queries"
import { BackToInbox } from "./BackToInbox"
import { composerClass, paneClass, screenClass, timelineTopClass, titlePillClass, topBarClass } from "./layout-classes"

/** Shows whose Conversation it is when the inbox has already loaded that. */
export function ConversationScreenSkeleton({ conversationId }: { conversationId?: string }) {
  const t = useTranslations("Messages")
  const queryClient = useQueryClient()
  const known = conversationId ? conversationFromInbox(queryClient, conversationId) : undefined
  return (
    <section className={screenClass} data-full-screen="" aria-busy="true">
      <div data-conversation-top-bar="" className={topBarClass}>
        <BackToInbox />
        <div
          className={cn(
            titlePillClass,
            "min-w-0 font-heading font-semibold max-md:col-start-2 max-md:max-w-full max-md:justify-self-center max-md:text-xs md:text-lg"
          )}
        >
          {known?.kind === "group" ? null : known ? (
            <MemberAvatar small name={known.otherMemberName ?? ""} image={known.otherMemberImage} />
          ) : (
            <Skeleton className="size-6 shrink-0 rounded-full" />
          )}
          {known ? (
            <span className="truncate">{known.otherMemberName ?? t("erasedMember")}</span>
          ) : (
            <Skeleton className="h-3.5 w-24 rounded-md md:h-4 md:w-36" />
          )}
        </div>
      </div>
      <div className={cn(paneClass, "relative overflow-hidden", timelineTopClass)} aria-hidden="true">
        <div className="mt-auto flex min-h-0 flex-col justify-end gap-3 pb-4">
          <div className="my-3 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <Skeleton className="h-3 w-28 rounded-md" />
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="flex items-end gap-2">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <Skeleton className="h-9 w-2/5 max-w-56 shrink-0 rounded-2xl" />
          </div>
          <Skeleton className="h-14 w-3/4 max-w-sm shrink-0 self-end rounded-2xl bg-primary/15" />
          <Skeleton className="ml-9 h-9 w-1/2 max-w-64 shrink-0 self-start rounded-2xl" />
          <div className="flex items-end gap-2">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <Skeleton className="h-14 w-3/4 max-w-sm shrink-0 rounded-2xl" />
          </div>
          <Skeleton className="h-10 w-2/5 max-w-56 shrink-0 self-end rounded-2xl bg-primary/15" />
          <div className="flex items-end gap-2">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <Skeleton className="h-9 w-1/2 max-w-64 shrink-0 rounded-2xl" />
          </div>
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
