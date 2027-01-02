import { MAX_GROUP_NAME_LENGTH } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { useSelector } from "@tanstack/react-form"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { ArrowRightIcon, PlusIcon, SendIcon, UsersRoundIcon } from "lucide-react"
import { lazy, Suspense, type ReactNode, useState } from "react"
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
import { Skeleton } from "@/shared/ui/base/skeleton"
import { createMessageIdempotencyKey } from "../composer/idempotency-key"
import { MemberSelection, type SelectedMember } from "../MemberSelection"
import { startConversationMutation } from "../mutations"
import { inboxQuery } from "../queries"

// Opening a profile or the inbox must not load the editing runtime.
const MessageField = lazy(() =>
  import("../composer/MessageField").then(({ MessageField }) => ({ default: MessageField }))
)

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
          <DialogTitle className="text-lg font-semibold">{t("newMessageTitle")}</DialogTitle>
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

  // A Group takes a name and a direct Conversation its first Message; the field not shown goes empty.
  const form = useAppForm({
    defaultValues: { members: initialMember ? [initialMember] : [], name: "", text: "" } as {
      members: SelectedMember[]
      name: string
      text: string
    },
    onSubmit: ({ value: { members, name, text } }) => {
      if (pending || !members.length) return
      const isGroup = members.length > 1
      if (!isGroup) {
        const existing = existingConversation(members[0].id)
        if (existing && !text.trim()) {
          openConversation(existing.id)
          return
        }
      }
      if (!(isGroup ? name : text).trim()) return
      start.mutate(
        {
          memberIds: members.map(({ id }) => id),
          name: isGroup ? name : "",
          text: isGroup ? "" : text,
          idempotencyKey
        },
        { onSuccess: ({ conversationId }) => openConversation(conversationId) }
      )
    }
  })
  const selected = useSelector(form.store, (state) => state.values.members)
  const ready = useSelector(form.store, ({ values }) => (values.members.length > 1 ? values.name : values.text).trim())
  const isGroup = selected.length > 1
  const existing = selected.length === 1 && existingConversation(selected[0].id)
  const canOpen = Boolean(existing && !ready)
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
              onChange={(members) => {
                if (members.length === 1 && field.state.value[0]?.id !== members[0].id)
                  form.setFieldValue("text", "")
                field.handleChange(members)
              }}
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
          ) : existing && !ready ? (
            <p className="text-sm text-muted-foreground">{t("existingConversationHint")}</p>
          ) : (
            <form.Field name="text">
              {(field) => (
                <Suspense fallback={<Skeleton className="h-16 rounded-2xl" />}>
                  <MessageField
                    aria-label={t("firstMessageLabel")}
                    placeholder={t("messagePlaceholder")}
                    value={field.state.value}
                    onChange={field.handleChange}
                    disabled={pending}
                    sendOnEnter
                  />
                </Suspense>
              )}
            </form.Field>
          )}
          {start.error ? (
            <FieldError>
              {t(start.error.kind === "unexpected" ? "startConversationFailed" : `errors.${start.error.kind}`)}
            </FieldError>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending || (!canOpen && !ready)}>
            {isGroup ? (
              <UsersRoundIcon aria-hidden="true" />
            ) : canOpen ? (
              <ArrowRightIcon aria-hidden="true" />
            ) : (
              <SendIcon aria-hidden="true" />
            )}
            {pending ? t("starting") : t(isGroup ? "createGroup" : canOpen ? "openConversation" : "sendMessage")}
          </Button>
        </div>
      ) : null}
    </form>
  )
}
