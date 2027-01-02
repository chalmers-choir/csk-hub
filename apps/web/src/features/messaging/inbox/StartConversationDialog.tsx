import { MAX_GROUP_NAME_LENGTH } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { PlusIcon, XIcon } from "lucide-react"
import { lazy, Suspense, type ReactNode, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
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
import { Input } from "@/shared/ui/base/input"
import { startConversationMutation } from "../mutations"
import { createMessageIdempotencyKey } from "../composer/idempotency-key"
import { MemberSelection, type SelectedMember } from "../MemberSelection"
import { FieldError } from "@/shared/ui/base/field"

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
  const ui = useTranslations("Ui")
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
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader className="pr-8">
          <DialogTitle>{t("startTitle")}</DialogTitle>
          <DialogDescription>{t("startCombinedDescription")}</DialogDescription>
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
  // A Group takes a name and a direct Conversation its first Message; the field not shown goes empty.
  const form = useAppForm({
    defaultValues: { members: initialMember ? [initialMember] : [], name: "", text: "" } as {
      members: SelectedMember[]
      name: string
      text: string
    },
    onSubmit: ({ value: { members, name, text } }) => {
      const isGroup = members.length > 1
      if (pending || !members.length || !(isGroup ? name : text).trim()) return
      start.mutate(
        {
          memberIds: members.map(({ id }) => id),
          name: isGroup ? name : "",
          text: members.length === 1 ? text : "",
          idempotencyKey
        },
        {
          onSuccess: ({ conversationId }) => {
            onStarted()
            void navigate({ to: "/messages/$conversationId", params: { conversationId } })
          }
        }
      )
    }
  })
  const selected = useSelector(form.store, (state) => state.values.members)
  const ready = useSelector(form.store, ({ values }) => (values.members.length > 1 ? values.name : values.text).trim())
  // Another selection or name is another Conversation, sent under a key of its own.
  const newIntent = { onChange: () => setIdempotencyKey(createMessageIdempotencyKey()) }
  const isGroup = selected.length > 1
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="grid gap-3"
    >
      <form.Field name="members" listeners={newIntent}>
        {(field) => <MemberSelection value={field.state.value} disabled={pending} onChange={field.handleChange} />}
      </form.Field>
      {selected.length ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t(isGroup ? "groupConversationMode" : "directConversationMode")}
        </p>
      ) : null}
      {isGroup ? (
        <form.Field name="name" listeners={newIntent}>
          {(field) => (
            <Input
              name={field.name}
              aria-label={t("groupName")}
              placeholder={t("groupName")}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              required
              maxLength={MAX_GROUP_NAME_LENGTH}
              disabled={pending}
            />
          )}
        </form.Field>
      ) : selected.length === 1 ? (
        <form.Field name="text">
          {(field) => (
            <Suspense fallback={<div className="min-h-16 rounded-2xl bg-input/50" aria-hidden="true" />}>
              <MessageField
                aria-label={t("firstMessageLabel")}
                placeholder={t("messagePlaceholder")}
                value={field.state.value}
                onChange={field.handleChange}
                disabled={pending}
              />
            </Suspense>
          )}
        </form.Field>
      ) : null}
      {start.error ? (
        <FieldError>
          {t(start.error.kind === "unexpected" ? "startConversationFailed" : `errors.${start.error.kind}`)}
        </FieldError>
      ) : null}
      <Button
        type="submit"
        className="w-fit max-w-full whitespace-normal"
        disabled={pending || selected.length === 0 || !ready}
      >
        {pending ? t("starting") : t(isGroup ? "createGroup" : "sendMessage")}
      </Button>
    </form>
  )
}
