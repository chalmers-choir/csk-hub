import { setReadReceipts } from "@csk-hub/api-client"
import { useMutation, useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { refreshConversationReceipts } from "@/features/messaging/queries"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Switch } from "@/shared/ui/base/switch"
import { readReceiptsQuery } from "../queries"

export function ReadReceiptSettings() {
  const t = useTranslations("AccountSettings")
  const { data } = useSuspenseQuery(readReceiptsQuery)
  const update = useMutation({
    mutationFn: async (readReceipts: boolean) => {
      const result = await setReadReceipts({ body: { readReceipts } })
      if (!result.response?.ok) throw new Error("Read receipt preference could not be saved")
      return readReceipts
    },
    onSuccess: async (readReceipts, _, __, { client }) => {
      // A read that started before the save would put the old choice back.
      await client.cancelQueries(readReceiptsQuery)
      client.setQueryData(readReceiptsQuery.queryKey, { readReceipts })
      await refreshConversationReceipts(client, readReceipts)
    }
  })

  return (
    <Card size="sm">
      <CardContent className="grid gap-2">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <label htmlFor="read-receipts" className="font-medium">
              {t("readReceipts")}
            </label>
            <p id="read-receipts-description" className="text-sm text-muted-foreground">
              {t("readReceiptsDescription")}
            </p>
          </div>
          <Switch
            id="read-receipts"
            aria-describedby="read-receipts-description"
            checked={data.readReceipts}
            disabled={update.isPending}
            onCheckedChange={(value) => update.mutate(value)}
          />
        </div>
        {update.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t("readReceiptsFailed")}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
