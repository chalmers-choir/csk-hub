import { useTranslations } from "@/core/i18n/translations"
import { MessageText } from "@/features/references"
import type { Conversation } from "../queries"

/** The Message a reply answers. Pressing it goes there. */
export function QuotedMessage({
  original,
  onJump
}: {
  original: Conversation["messages"][number]["original"]
  onJump: () => void
}) {
  const t = useTranslations("Messages")
  return (
    <button
      type="button"
      className="mb-1 block w-full cursor-pointer rounded-md border-l-2 bg-black/10 px-2 py-1 text-left text-xs"
      disabled={!original}
      onClick={onJump}
    >
      {original ? (
        <>
          <strong>{original.authorName ?? t("erasedMember")}</strong>
          <span className="line-clamp-2">
            <MessageText text={original.snippet} plain />
          </span>
        </>
      ) : (
        t("originalMissing")
      )}
    </button>
  )
}
