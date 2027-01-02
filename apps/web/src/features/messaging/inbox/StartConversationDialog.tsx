import { MAX_GROUP_NAME_LENGTH } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { useSelector } from "@tanstack/react-form"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { ArrowRightIcon, PlusIcon, UsersRoundIcon } from "lucide-react"
import { type ReactNode, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { FieldError } from "@/shared/ui/base/field"
import { Input } from "@/shared/ui/base/input"
import { createMessageIdempotencyKey } from "../composer/idempotency-key"
import { MemberSelection, type SelectedMember } from "../MemberSelection"
import { startConversationMutation } from "../mutations"
import { inboxQuery } from "../queries"

export function StartConversationDialog({
  initialMember,
  children,
  size
}: {
  initialMember?: SelectedMember
  children?: ReactNode
  /** The size of the button that opens it, when `children` give it its content. */
  size?: "default" | "icon"
}) {
  const t = useTranslations("Messages")
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          children ? (
            <Button type="button" size={size} />
          ) : (
            <Button type="button" size="icon-sm" aria-label={t("startTitle")} title={t("startTitle")} />
          )
        }
      >
        {children ?? <PlusIcon aria-hidden="true" />}
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-3xl p-0 sm:max-h-[calc(100dvh-2rem)] sm:max-w-md"
        overlayClassName="supports-backdrop-filter:backdrop-blur-none"
      >
        <DialogHeader className="border-b px-4 py-4 pr-14">
          <DialogTitle className="text-lg font-semibold">{t("newConversationTitle")}</DialogTitle>
          <DialogDescription className="sr-only">{t("startCombinedDescription")}</DialogDescription>
        </DialogHeader>
        <StartConversationForm initialMember={initialMember} onStarted={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function StartConversationForm({
  initialMember,
  onStarted
}: {
  initialMember?: SelectedMember
  onStarted: () => void
}) {
  const t = useTranslations("Messages")
  const navigate = useNavigate()
  const [idempotencyKey, setIdempotencyKey] = useState(createMessageIdempotencyKey)
  const start = useMutation(startConversationMutation)
  const pending = start.isPending
  // Use the inbox we already have; a profile's message button knows when there is a Direct Conversation.
  const { data: inbox } = useQuery({ ...inboxQuery, enabled: false })
  const recent = (inbox ?? [])
    .flatMap((item) =>
      item.kind === "direct" && item.canSend && item.otherMemberProfileId && item.otherMemberName
        ? [{ id: item.otherMemberProfileId, name: item.otherMemberName }]
        : []
    )
    .slice(0, 8)

  function existingConversation(memberId: string) {
    return inbox?.find((item) => item.kind === "direct" && item.canSend && item.otherMemberProfileId === memberId)
  }

  function openConversation(conversationId: string) {
    onStarted()
    void navigate({ to: "/messages/$conversationId", params: { conversationId } })
  }

  // A Group takes a name; a Direct Conversation opens without sending a Message.
  const form = useAppForm({
    defaultValues: { members: initialMember ? [initialMember] : [], name: "" } as {
      members: SelectedMember[]
      name: string
    },
    onSubmit: ({ value: { members, name } }) => {
      if (pending || !members.length) return
      const isGroup = members.length > 1
      if (!isGroup) {
        const existing = existingConversation(members[0].id)
        if (existing) {
          openConversation(existing.id)
          return
        }
      }
      if (isGroup && !name.trim()) return
      start.mutate(
        {
          memberIds: members.map(({ id }) => id),
          name: isGroup ? name : "",
          idempotencyKey
        },
        { onSuccess: ({ conversationId }) => openConversation(conversationId) }
      )
    }
  })
  const selected = useSelector(form.store, (state) => state.values.members)
  const name = useSelector(form.store, (state) => state.values.name)
  const isGroup = selected.length > 1
  const ready = selected.length > 0 && (!isGroup || Boolean(name.trim()))
  // Another selection or name is another Conversation, sent under a key of its own.
  const newIntent = { onChange: () => setIdempotencyKey(createMessageIdempotencyKey()) }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="grid min-h-0 gap-3 overflow-y-auto px-4 pt-3 pb-4"
    >
      <div className="grid gap-2">
        <p className="text-sm font-medium text-muted-foreground">{t("recipients")}</p>
        <form.Field name="members" listeners={newIntent}>
          {(field) => (
            <MemberSelection
              value={field.state.value}
              disabled={pending}
              suggestions={recent}
              onChange={field.handleChange}
            />
          )}
        </form.Field>
      </div>
      {selected.length ? (
        <div className="grid gap-3 border-t pt-3">
          {isGroup ? (
            <form.Field name="name" listeners={newIntent}>
              {(field) => (
                <label className="grid gap-1.5 text-sm font-medium">
                  {t("groupName")}
                  <Input
                    name={field.name}
                    placeholder={t("groupName")}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    required
                    maxLength={MAX_GROUP_NAME_LENGTH}
                    disabled={pending}
                  />
                </label>
              )}
            </form.Field>
          ) : null}
          {start.error ? (
            <FieldError>
              {t(start.error.kind === "unexpected" ? "startConversationFailed" : `errors.${start.error.kind}`)}
            </FieldError>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending || !ready}>
            {isGroup ? <UsersRoundIcon aria-hidden="true" /> : <ArrowRightIcon aria-hidden="true" />}
            {pending ? t("starting") : t("startAction")}
          </Button>
        </div>
      ) : null}
    </form>
  )
}
