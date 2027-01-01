import { OnlineIndicator, useOnlineMembers } from "@/core/realtime/OnlineIndicator"
import { Link } from "@tanstack/react-router"
import { ChevronLeftIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { cn } from "@/shared/utils"
import type { Conversation } from "../queries"
import { GroupControls } from "./GroupControls"
import { floatingClass, titlePillClass, topBarClass } from "./layout-classes"

export function ConversationTopBar({
  conversationId,
  conversation
}: {
  conversationId: string
  conversation: Conversation
}) {
  const t = useTranslations("Messages")
  const isOnline = useOnlineMembers([conversation.otherMemberProfileId])
  const title = conversation.otherMemberName ?? t("erasedMember")
  const titleContent = (
    <>
      {conversation.kind === "direct" ? (
        <span className="relative shrink-0">
          <MemberAvatar small name={title} image={conversation.otherMemberImage} />
          <span className="absolute right-0 bottom-0 flex">
            <OnlineIndicator online={isOnline(conversation.otherMemberProfileId)} />
          </span>
        </span>
      ) : null}
      <span className="truncate">{title}</span>
      {conversation.otherMemberIsFormer ? <AssociationStatusBadge status="former" /> : null}
    </>
  )

  return (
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
  )
}
