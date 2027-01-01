import type { BroadcastRecipients } from "@csk-hub/api-client"
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue
} from "@/shared/ui/base/combobox"
import { Textarea } from "@/shared/ui/base/textarea"
import { broadcastMutation } from "./mutations"
import { type NotificationFeedback, NotificationFeedbackMessage } from "./NotificationFeedback"
import { broadcastRecipientsQuery } from "./queries"

type NotificationRecipient = BroadcastRecipients["users"][number]

export function SendToSelectedUsersCard() {
  const t = useTranslations("PushNotifications")
  const [message, setMessage] = useState("")
  const [feedback, setFeedback] = useState<NotificationFeedback | null>(null)
  const [search, setSearch] = useState("")
  const [searchQuery] = useDebouncedValue(search, { wait: 250 })
  const recipients = useQuery(broadcastRecipientsQuery(searchQuery))
  const users = recipients.data?.users ?? []
  const requiresPush = recipients.data?.requiresPush ?? false
  const [selectedUsers, setSelectedUsers] = useState<NotificationRecipient[]>([])
  const selectedUserIds = selectedUsers.map((user) => user.id)
  const broadcast = useMutation(broadcastMutation)
  const isPending = broadcast.isPending

  function changeSelection(ids: string[]) {
    setSelectedUsers(
      ids.flatMap((id) => {
        const user = users.find((item) => item.id === id) ?? selectedUsers.find((item) => item.id === id)
        return user ? [user] : []
      })
    )
  }

  function sendToSelectedUsers() {
    if (selectedUserIds.length === 0) return
    setFeedback(null)
    broadcast.mutate(
      { message, userIds: selectedUserIds },
      {
        onSuccess: (result) => {
          setFeedback({
            success: result.success,
            message: result.success
              ? result.delivery === "queued"
                ? t("queued", { count: result.queued })
                : t("sentToSelected", {
                    accepted: result.accepted,
                    attempted: result.accepted + result.failed,
                    failed: result.failed
                  })
              : t(result.error)
          })
          if (result.success) setMessage("")
        },
        onError: () => setFeedback({ success: false, message: t("sendSelectedFailed") })
      }
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("selectedTitle")}</CardTitle>
        <CardDescription>{t(requiresPush ? "selectedPushDescription" : "selectedDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Combobox
          multiple
          value={selectedUserIds}
          onValueChange={changeSelection}
          inputValue={search}
          onInputValueChange={setSearch}
          filter={null}
        >
          <ComboboxChips>
            <ComboboxValue>
              {() =>
                selectedUsers.map((user) => (
                  <ComboboxChip key={user.id} showRemove>
                    {user.name}
                  </ComboboxChip>
                ))
              }
            </ComboboxValue>
            <ComboboxChipsInput
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchLabel")}
              maxLength={200}
              disabled={isPending}
            />
          </ComboboxChips>
          <ComboboxContent>
            <ComboboxList>
              <ComboboxEmpty>
                {recipients.isFetching || search !== searchQuery
                  ? t("searching")
                  : recipients.isError
                    ? t("searchFailed")
                    : t(requiresPush ? "noPushRecipients" : "noRecipientsFound")}
              </ComboboxEmpty>
              {users.map((user) => (
                <ComboboxItem key={user.id} value={user.id}>
                  <span>{user.name}</span>
                  <span className="text-muted-foreground">{user.email}</span>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <Textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={t("messagePlaceholder")}
          aria-label={t("messagePlaceholder")}
          disabled={isPending}
        />
        <Button
          type="button"
          className="w-fit"
          onClick={sendToSelectedUsers}
          disabled={isPending || selectedUserIds.length === 0 || !message.trim()}
        >
          {isPending ? t("sending") : t("sendToSelected")}
        </Button>
        {feedback ? <NotificationFeedbackMessage feedback={feedback} /> : null}
      </CardContent>
    </Card>
  )
}
