import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { useOnlineMembers, useWarmOnlineMembers, WithOnlineIndicator } from "@/core/realtime/OnlineIndicator"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { cn } from "@/shared/utils"
import type { Conversation } from "../queries"
import { BackToInbox } from "./BackToInbox"
import { GroupAvatar } from "./GroupAvatar"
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
  useWarmOnlineMembers(conversation.kind === "group" ? conversation.members.map(({ id }) => id) : [])
  const title = conversation.otherMemberName ?? t("erasedMember")
  const titleContent = (
    <>
      {conversation.kind === "direct" ? (
        <WithOnlineIndicator small online={isOnline(conversation.otherMemberProfileId)}>
          <MemberAvatar small name={title} image={conversation.otherMemberImage} />
        </WithOnlineIndicator>
      ) : (
        <GroupAvatar members={conversation.members} small />
      )}
      <span className="truncate">{title}</span>
      {conversation.otherMemberIsFormer ? <AssociationStatusBadge status="former" /> : null}
    </>
  )

  return (
    <div data-conversation-top-bar="" className={topBarClass}>
      <BackToInbox />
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
