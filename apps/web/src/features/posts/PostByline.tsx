import type { GroupLabel } from "@csk-hub/api-client"
import { Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { PostTime } from "./PostTime"

export function PostByline({
  authorName,
  authorImage,
  authorIsFormer,
  publisher,
  lastEditorName,
  lastEditorRecorded,
  publishedAt,
  editedAt,
  compact = false
}: {
  authorName: string | null
  authorImage: string | null
  authorIsFormer: boolean
  publisher: GroupLabel | null
  lastEditorName: string | null
  lastEditorRecorded: boolean
  publishedAt: Date
  editedAt: Date | null
  compact?: boolean
}) {
  const t = useTranslations("Posts")
  const groupLabel = useActingGroupLabel()
  const status = useTranslations("AssociationStatus")
  const author = authorName ?? t("erasedMember")
  const formerBadge = compact ? (
    <span role="img" aria-label={status("badge.former")} title={status("badge.former")}>
      {"🦖"}
    </span>
  ) : (
    <AssociationStatusBadge status="former" />
  )
  return (
    <span className="inline-flex min-w-0 items-center gap-2 align-middle">
      {publisher ? (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden="true">
          <Users className="size-3.5" />
        </span>
      ) : (
        <MemberAvatar name={author} image={authorImage} small />
      )}
      <span className="min-w-0 break-words">
        {publisher ? groupLabel(publisher) : author}{" "}
        {!publisher && authorIsFormer ? formerBadge : null} {t("bylineSeparator")}{" "}
        <PostTime date={publishedAt} />
        {editedAt ? (
          <>
            {" "}
            {t("bylineSeparator")}{" "}
            {lastEditorRecorded ? t("lastEditedBy", { name: lastEditorName ?? t("erasedMember") }) : t("edited")}{" "}
            <PostTime date={editedAt} withTime />
          </>
        ) : null}
      </span>
    </span>
  )
}
