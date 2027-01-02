import { useTranslations } from "@/core/i18n/translations"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import type { Conversation } from "../queries"
import { GroupAvatar } from "./GroupAvatar"
import { GroupControls } from "./GroupControls"

/** The top of the chat, not a Message or an empty inbox row. */
export function ConversationIntro({ conversation, empty }: { conversation: Conversation; empty: boolean }) {
  const t = useTranslations("Messages")
  const title = conversation.otherMemberName ?? t("erasedMember")
  const group = conversation.kind === "group"

  return (
    <div data-conversation-intro="" className="flex flex-col items-center gap-2 px-4 pt-6 pb-8 text-center">
      {group ? (
        <GroupAvatar members={conversation.members} />
      ) : (
        <MemberAvatar
          name={title}
          image={conversation.otherMemberImage}
          className="size-24 [&_[data-slot=avatar-fallback]]:text-3xl"
        />
      )}
      <p className="mt-2 font-heading text-xl font-semibold wrap-break-word">{title}</p>
      {empty && conversation.canSend ? <p className="text-sm text-muted-foreground">{t("writeBelow")}</p> : null}
      {group && conversation.canSend ? (
        <>
          {!empty ? (
            <p className="text-sm text-muted-foreground">{t("groupMembers", { count: conversation.members.length })}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap justify-center gap-3">
            {(["add", "rename", "members"] as const).map((section) => (
              <GroupControls
                key={section}
                section={section}
                conversationId={conversation.conversationId}
                name={title}
                members={conversation.members}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
