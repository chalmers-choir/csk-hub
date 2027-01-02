import type { DiscussionComment, ReactionCount } from "@csk-hub/api-client"
import { useMutation } from "@tanstack/react-query"
import { PencilIcon, ReplyIcon, Trash2Icon } from "lucide-react"
import { type ComponentProps, useContext, useEffect, useRef, useState } from "react"
import { CompactTime } from "@/core/i18n/CompactTime"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { optimisticReaction, ReactionBar } from "@/features/reactions"
import { InlineReferenceText } from "@/features/references"
import { Button } from "@/shared/ui/base/button"
import { toast } from "@/shared/ui/base/toast"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { PressHold } from "@/shared/ui/PressHold"
import { cn } from "@/shared/utils"
import { CommentForm } from "./CommentForm"
import { EditingComment, type OnReply, parentReference } from "./discussion-context"
import { deleteCommentMutation, reactionMutation, saveCommentMutation } from "./mutations"
import type { Parent } from "./queries"

export function Comment({ path, comment, onReply }: { path: Parent; comment: DiscussionComment; onReply: OnReply }) {
  const t = useTranslations("Discussion")
  const posts = useTranslations("Posts")
  const { id: editingId, set: setEditingId, selfImage } = useContext(EditingComment)
  const editing = editingId === comment.id
  const locked = editingId !== null && !editing
  const [editDraft, setEditDraft] = useState(comment.text)
  const [deleting, setDeleting] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const remove = useMutation(deleteCommentMutation(path, comment.parentCommentId ?? undefined))
  const edit = useMutation(saveCommentMutation(path, comment.id, comment.parentCommentId ?? undefined))
  const beginEdit = () => {
    if (editingId || edit.isPending) return
    if (!edit.isError) setEditDraft(comment.text)
    setActionsOpen(false)
    setEditingId(comment.id)
  }
  const closeEdit = () => setEditingId((current) => (current === comment.id ? null : current))
  useEffect(
    () => () => setEditingId((current) => (current === comment.id ? null : current)),
    [comment.id, setEditingId]
  )
  useEffect(() => {
    if (comment.deleted || !comment.canEdit) setEditingId((current) => (current === comment.id ? null : current))
  }, [comment.deleted, comment.canEdit, comment.id, setEditingId])
  const displayText = edit.isPending ? edit.variables.text : comment.text
  const name = comment.authorName ?? posts("erasedMember")
  const menuLocked = locked || editing || edit.isPending
  const closeActions = () => setActionsOpen(false)
  // Clear an old open menu before rendering the locked state; it must not reopen after editing.
  if (menuLocked && actionsOpen) setActionsOpen(false)
  if (remove.isPending && !comment.replyCount) return null
  if (remove.isPending)
    return (
      <article aria-busy="true" className="ml-13 text-sm italic text-muted-foreground">
        {t("removing")}
      </article>
    )
  if (comment.deleted) return <article className="ml-13 text-sm italic text-muted-foreground">{t("deleted")}</article>
  return (
    <article className="flex min-w-0 text-sm">
      <PressHold
        anchor={anchor}
        disabled={menuLocked}
        onHold={() => setActionsOpen(true)}
        className={cn(
          "flex min-w-0 flex-1 gap-3 rounded-md motion-safe:transition-colors motion-safe:duration-150",
          actionsOpen && !menuLocked && "bg-muted/50"
        )}
      >
        <MemberAvatar
          name={name}
          image={comment.canEdit ? (selfImage ?? comment.authorImage) : comment.authorImage}
          className={comment.parentCommentId ? "size-9 shrink-0" : "size-11 shrink-0"}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <header className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium wrap-anywhere">{name}</span>
            {comment.authorIsFormer ? <AssociationStatusBadge status="former" /> : null}
            <CompactTime className="text-xs text-muted-foreground" date={new Date(comment.createdAt)} />
            {edit.isPending ? (
              <span role="status" className="text-xs text-muted-foreground">
                {t("saving")}
              </span>
            ) : null}
            {comment.editedAt && !edit.isPending ? (
              <span className="text-xs text-muted-foreground">{t("edited")}</span>
            ) : null}
          </header>
          {editing && comment.canEdit ? (
            <CommentForm
              path={path}
              initialText={editDraft}
              failed={edit.isError}
              close={closeEdit}
              submit={(text) => {
                setEditDraft(text)
                closeEdit()
                edit.mutate(
                  { text },
                  {
                    onError: () => {
                      setEditingId((current) => current ?? comment.id)
                      toast.add({ type: "error", title: t("error") })
                    }
                  }
                )
              }}
            />
          ) : (
            <div className="whitespace-pre-wrap wrap-anywhere">
              <InlineReferenceText text={displayText} self={parentReference(path)} />
            </div>
          )}
          {!editing ? (
            <div className="flex flex-wrap items-center gap-1">
              <CommentReactions
                path={path}
                commentId={comment.id}
                reactions={comment.reactions}
                parentCommentId={comment.parentCommentId ?? undefined}
                picker={{
                  open: actionsOpen && !menuLocked,
                  onOpenChange: setActionsOpen,
                  anchor,
                  actionLabel: t("actions"),
                  disabled: menuLocked,
                  actions: (
                    <CommentActions
                      comment={comment}
                      onReply={() => {
                        closeActions()
                        onReply(comment)
                      }}
                      onEdit={beginEdit}
                      onDelete={() => {
                        closeActions()
                        setDeleting(true)
                      }}
                    />
                  )
                }}
              />
              {comment.canDelete ? (
                <ConfirmDialog
                  open={deleting && !locked}
                  onOpenChange={(open) => {
                    if (!locked) setDeleting(open)
                  }}
                  title={t("confirm")}
                  description={t("permanent")}
                  confirmLabel={t("remove")}
                  pending={remove.isPending}
                  error={remove.isError ? t("error") : undefined}
                  onConfirm={() => {
                    setDeleting(false)
                    remove.mutate(comment.id, { onError: () => toast.add({ type: "error", title: t("error") }) })
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </PressHold>
    </article>
  )
}

/** The menu is closed and locked while a comment is edited, so these need no lock of their own. */
function CommentActions({
  comment,
  onReply,
  onEdit,
  onDelete
}: {
  comment: DiscussionComment
  onReply: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const t = useTranslations("Discussion")
  return (
    <div className="flex flex-wrap gap-1 border-t pt-1">
      <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={onReply}>
        <ReplyIcon aria-hidden="true" />
        {t("reply")}
      </Button>
      {comment.canEdit ? (
        <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
          <PencilIcon aria-hidden="true" />
          {t("edit")}
        </Button>
      ) : null}
      {comment.canDelete ? (
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onDelete}>
          <Trash2Icon aria-hidden="true" />
          {t("remove")}
        </Button>
      ) : null}
    </div>
  )
}

function CommentReactions({
  path,
  reactions,
  commentId,
  parentCommentId,
  picker
}: {
  path: Parent
  reactions: ReactionCount[]
  commentId: string
  parentCommentId?: string
  picker: NonNullable<ComponentProps<typeof ReactionBar>["picker"]>
}) {
  const t = useTranslations("Discussion")
  const { id: editingId } = useContext(EditingComment)
  const mutation = useMutation(reactionMutation(path, commentId, parentCommentId))
  const shown = mutation.isPending ? optimisticReaction(reactions, mutation.variables) : reactions
  const hasReactions = shown.length > 0
  return (
    <div className="min-w-0">
      <ReactionBar
        reactions={shown}
        picker={{
          ...picker,
          actionTrigger: !hasReactions,
          triggerClassName: hasReactions ? "" : "sr-only focus-visible:not-sr-only"
        }}
        disabled={editingId !== null}
        onChange={(emoji) => {
          if (!editingId) mutation.mutate(emoji)
        }}
      />
      {mutation.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      ) : null}
    </div>
  )
}
