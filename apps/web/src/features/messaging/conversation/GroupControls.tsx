import { PencilIcon, SettingsIcon, UserRoundPlusIcon, UsersRoundIcon, XIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { OnlineIndicator, useOnlineMembers } from "@/core/realtime/OnlineIndicator"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { GroupCommandForm } from "./GroupCommandForm"
import { LeaveGroupDialog } from "./LeaveGroupDialog"

export function GroupControls({
  conversationId,
  name,
  members,
  section = "all"
}: {
  conversationId: string
  name: string
  members: { id: string; name: string }[]
  section?: "all" | "add" | "rename" | "members"
}) {
  const t = useTranslations("Messages")
  const ui = useTranslations("Ui")
  const actions = {
    all: { Icon: SettingsIcon, label: t("groupSettings") },
    add: { Icon: UserRoundPlusIcon, label: t("groupIntroAdd") },
    rename: { Icon: PencilIcon, label: t("groupIntroName") },
    members: { Icon: UsersRoundIcon, label: t("groupIntroMembers") }
  }
  const { Icon, label } = actions[section]
  const isQuickAction = section !== "all"
  return (
    <Dialog>
      <DialogTrigger
        render={
          isQuickAction ? (
            <button
              type="button"
              className="flex min-w-16 flex-col items-center gap-1.5 rounded-lg px-1 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-95"
            />
          ) : (
            <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={label} title={label} />
          )
        }
      >
        {isQuickAction ? (
          <>
            <span className="grid size-11 place-items-center rounded-full bg-muted text-foreground">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span>{label}</span>
          </>
        ) : (
          <Icon aria-hidden="true" />
        )}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader className="pr-8">
          <DialogTitle>
            {section === "add"
              ? t("addMembers")
              : section === "rename"
                ? t("renameGroup")
                : section === "members"
                  ? t("groupIntroMembers")
                  : t("groupSettings")}
          </DialogTitle>
          <DialogDescription>{t("groupSettingsDescription")}</DialogDescription>
        </DialogHeader>
        <DialogClose
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute right-4 top-4"
              aria-label={ui("close")}
            />
          }
        >
          <XIcon aria-hidden="true" />
        </DialogClose>
        <div className="grid gap-6">
          {section === "all" || section === "members" ? (
            <section>
              <h2 className="mb-2 font-medium">{t("groupMembers", { count: members.length })}</h2>
              <GroupMemberList members={members} />
              {section === "all" ? (
                <GroupCommandForm operation="add" conversationId={conversationId} members={members} />
              ) : null}
            </section>
          ) : null}
          {section === "add" ? (
            <GroupCommandForm operation="add" conversationId={conversationId} members={members} />
          ) : null}
          {section === "all" || section === "rename" ? (
            <GroupCommandForm
              operation="rename"
              conversationId={conversationId}
              name={name}
              startEditing={section === "rename"}
            />
          ) : null}
          {section === "all" ? <LeaveGroupDialog conversationId={conversationId} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The Conversation warms this batch; only the open dialog polls for changes. */
function GroupMemberList({ members }: { members: { id: string; name: string }[] }) {
  const isOnline = useOnlineMembers(members.map((member) => member.id))
  return (
    <ul className="mb-3 space-y-1 text-sm">
      {members.map((member) => (
        <li key={member.id} className="flex items-center gap-1.5 wrap-break-word">
          {member.name}
          <span className="inline-flex size-2.5 shrink-0 items-center">
            <OnlineIndicator online={isOnline(member.id)} />
          </span>
        </li>
      ))}
    </ul>
  )
}
