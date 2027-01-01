import { useMutation, useQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { Switch } from "@/shared/ui/base/switch"
import { receiptsMutation } from "../mutations"
import { receiptsQuery } from "../queries"

/** Turns Read Receipts on or off in every Conversation, both the member's own and those they see. */
export function ReadReceiptsSwitch() {
  const t = useTranslations("Messages")
  const { data } = useQuery(receiptsQuery)
  const update = useMutation(receiptsMutation)
  if (!data) return null
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <Switch
          checked={data.readReceipts}
          disabled={update.isPending}
          onCheckedChange={(value) => update.mutate(value)}
        />
        {t("readReceipts")}
      </label>
      {update.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("updateFailed")}
        </p>
      )}
    </>
  )
}
