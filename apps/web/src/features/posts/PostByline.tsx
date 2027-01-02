import type { GroupLabel } from "@csk-hub/api-client"
import { Users } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "@/shared/utils"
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
  compact = false,
  detail = false,
  audience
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
  detail?: boolean
  audience?: ReactNode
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
  const avatar = publisher ? (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-muted", detail ? "size-11" : "size-6")}
      aria-hidden="true"
    >
      <Users className={detail ? "size-5" : "size-3.5"} />
    </span>
  ) : (
    <MemberAvatar
      name={author}
      image={authorImage}
      small={!detail}
      className={detail ? "size-11 shrink-0" : undefined}
    />
  )
  const identity = (
    <>
      {publisher ? groupLabel(publisher) : author} {!publisher && authorIsFormer ? formerBadge : null}
    </>
  )
  const edited = editedAt ? (
    <>
      {lastEditorRecorded ? t("lastEditedBy", { name: lastEditorName ?? t("erasedMember") }) : t("edited")}{" "}
      <PostTime date={editedAt} withTime />
    </>
  ) : null
  if (detail)
    return (
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {avatar}
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-semibold text-sm wrap-anywhere">{identity}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <PostTime date={publishedAt} />
            {audience}
            {edited ? <span>{edited}</span> : null}
          </div>
        </div>
      </div>
    )
  return (
    <span className="inline-flex min-w-0 items-center gap-2 align-middle">
      {avatar}
      <span className="min-w-0 break-words">
        {identity} {t("bylineSeparator")} <PostTime date={publishedAt} />
        {edited ? (
          <>
            {" "}
            {t("bylineSeparator")} {edited}
          </>
        ) : null}
      </span>
    </span>
  )
}
