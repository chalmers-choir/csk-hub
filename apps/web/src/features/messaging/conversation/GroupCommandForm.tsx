import { MAX_GROUP_NAME_LENGTH } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import { addGroupMembersMutation, renameGroupMutation } from "../mutations"
import { MemberSelection } from "../MemberSelection"
import { FieldError } from "@/shared/ui/base/field"

type Member = { id: string; name: string }
const operationLabels = {
  add: "addMembers",
  rename: "renameGroup"
} as const

export function GroupCommandForm({
  operation,
  conversationId,
  name,
  members = [],
  startEditing = false
}: {
  operation: keyof typeof operationLabels
  conversationId?: string
  name?: string
  members?: Member[]
  startEditing?: boolean
}) {
  const t = useTranslations("Messages")
  const common = useTranslations("Common")
  const nameInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(startEditing)
  const rename = useMutation(renameGroupMutation)
  const add = useMutation(addGroupMembersMutation)
  const command = operation === "rename" ? rename : add
  const pending = command.isPending
  const selectsMembers = operation === "add"
  const form = useAppForm({
    defaultValues: { name: name ?? "", members: [] } as { name: string; members: Member[] },
    onSubmit: ({ value }) => {
      const done = {
        onSuccess: () => {
          form.reset({ name: name ?? "", members: [] })
          setEditing(false)
        }
      }
      if (operation === "rename") rename.mutate({ conversationId: conversationId ?? "", name: value.name }, done)
      else add.mutate({ conversationId: conversationId ?? "", memberIds: value.members.map(({ id }) => id) }, done)
    }
  })
  const draftName = useSelector(form.store, (state) => state.values.name)
  const selected = useSelector(form.store, (state) => state.values.members)
  const canRename = editing && draftName.trim().length > 0 && draftName.trim() !== (name ?? "").trim()
  useEffect(() => {
    if (editing) nameInput.current?.focus()
  }, [editing])
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="grid gap-3"
    >
      {operation === "rename" ? (
        <div className="grid gap-2">
          <label htmlFor={`group-name-${conversationId}`} className="text-sm font-medium">
            {t("groupName")}
          </label>
          <div className="flex items-center gap-2">
            <form.Field name="name">
              {(field) => (
                <Input
                  ref={nameInput}
                  id={`group-name-${conversationId}`}
                  name={field.name}
                  value={editing ? field.state.value : (name ?? "")}
                  onChange={(event) => field.handleChange(event.target.value)}
                  required
                  maxLength={MAX_GROUP_NAME_LENGTH}
                  disabled={!editing || pending}
                  className="min-w-0 flex-1"
                />
              )}
            </form.Field>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={pending}
              onClick={() => {
                form.setFieldValue("name", name ?? "")
                setEditing((current) => !current)
              }}
            >
              {editing ? common("cancel") : common("edit")}
            </Button>
          </div>
        </div>
      ) : null}
      {selectsMembers ? (
        <form.Field name="members">
          {(field) => (
            <MemberSelection
              value={field.state.value}
              onChange={field.handleChange}
              disabled={pending}
              excludedIds={members.map((member) => member.id)}
            />
          )}
        </form.Field>
      ) : null}
      {command.error ? (
        <FieldError>
          {t(command.error.kind === "unexpected" ? "groupUpdateFailed" : `errors.${command.error.kind}`)}
        </FieldError>
      ) : null}
      {command.isSuccess ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("groupUpdated")}
        </p>
      ) : null}
      {operation !== "rename" || editing ? (
        <Button
          type="submit"
          className="w-fit max-w-full justify-self-start whitespace-normal"
          variant="default"
          disabled={pending || (selectsMembers && selected.length === 0) || (operation === "rename" && !canRename)}
        >
          {pending ? t("savingGroup") : t(operationLabels[operation])}
        </Button>
      ) : null}
    </form>
  )
}
