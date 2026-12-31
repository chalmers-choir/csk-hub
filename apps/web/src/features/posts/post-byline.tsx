import type { GroupLabel } from "@csk-hub/api-client"
import { Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { PostTime } from "./PostTime"

export function PostByline({
  authorName,
  authorImage,
  showAuthor,
  publisher,
  lastEditorName,
  lastEditorRecorded,
  publishedAt,
  editedAt
}: {
  authorName: string | null
  authorImage: string | null
  showAuthor: boolean
  publisher: GroupLabel | null
  lastEditorName: string | null
  lastEditorRecorded: boolean
  publishedAt: Date
  editedAt: Date | null
}) {
  const t = useTranslations("Posts")
  const groupLabel = useGroupLabel()
  const author = authorName ?? t("formerMember")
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
        {publisher ? (
          <>
            {groupLabel(publisher)}
            {showAuthor ? (
              <>
                {" "}
                {t("bylineSeparator")} {t("postedBy", { name: author })}
              </>
            ) : null}
          </>
        ) : (
          author
        )}{" "}
        {t("bylineSeparator")} <PostTime date={publishedAt} />
        {editedAt ? (
          <>
            {" "}
            {t("bylineSeparator")}{" "}
            {lastEditorRecorded ? t("lastEditedBy", { name: lastEditorName ?? t("formerMember") }) : t("edited")}{" "}
            <PostTime date={editedAt} withTime />
          </>
        ) : null}
      </span>
    </span>
  )
}
