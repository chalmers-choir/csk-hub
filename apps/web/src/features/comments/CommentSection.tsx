import type { DiscussionComment, ReactionCount } from "@csk-hub/api-client"
import { COMMENT_MAX_LENGTH } from "@csk-hub/shared/shared/comments"
import { useInfiniteQuery, useMutation, useMutationState, useQueryClient } from "@tanstack/react-query"
import { ArrowUpIcon, PencilIcon, ReplyIcon, Trash2Icon, XIcon } from "lucide-react"
import {
  createContext,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentProps,
  type Dispatch,
  type SetStateAction
} from "react"
import { isUnauthenticated, isUnavailable } from "@/core/api-client/result"
import { sessionScope, useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { optimisticReaction, optimisticPostReactions, ReactionBar } from "@/features/reactions"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { DetailFooter } from "@/shared/layouts/DetailFooter"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { toast } from "@/shared/ui/base/toast"
import { InlineReferenceText, type ReferenceTarget } from "@/features/references"
import { ReferenceTextField, type ReferenceTextFieldHandle } from "@/features/references/editor"
import { PressHold } from "@/shared/ui/PressHold"
import { CompactTime } from "@/core/i18n/CompactTime"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import {
  createCommentMutation,
  deleteCommentMutation,
  postReactionMutation,
  postReactionMutationKey,
  reactionMutation,
  saveCommentMutation,
  type PostReactionChoice
} from "./mutations"
import { discussionQuery, type Parent, useDiscussionHeadRefresh } from "./queries"
import { dismissFailedCreate, type CreateCommentInput, type PendingCreate, usePendingCreates } from "./pending-comment"

type ReplyTarget = { rootId: string; id: string; name: string | null }
type DraftControl = { restore: (text: string) => boolean }
type PendingActions = { retry: (input: CreateCommentInput) => void; restore: (input: CreateCommentInput) => void }

function parentReference(path: Parent): ReferenceTarget {
  return { kind: path.kind, id: path.parentId }
}

const EditingComment = createContext<{
  id: string | null
  set: Dispatch<SetStateAction<string | null>>
  selfImage?: string | null
}>({
  id: null,
  set: () => {}
})

export function CommentSection(path: Parent) {
  const t = useTranslations("Discussion")
  const query = useInfiniteQuery(discussionQuery(path))
  const [reply, setReply] = useState<ReplyTarget | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const composer = useRef<ReferenceTextFieldHandle>(null)
  const draftControl = useRef<DraftControl>(null)
  const session = useSession()
  const account = sessionScope(session)
  const client = useQueryClient()
  const create = useMutation(createCommentMutation(path, account))
  const pending = usePendingCreates(path)
  const pendingActions: PendingActions = {
    retry: (input) => {
      if (!editingId) create.mutate(input)
    },
    restore: (input) => {
      if (editingId) return
      if (!draftControl.current?.restore(input.text)) {
        toast.add({ title: t("finishDraft"), type: "error" })
        return
      }
      setReply(
        input.parentCommentId && input.replyTo
          ? { rootId: input.parentCommentId, id: input.replyTo, name: input.replyName ?? null }
          : null
      )
      dismissFailedCreate(client, path, account, input.requestId)
    }
  }
  const onReply = (target: DiscussionComment) => {
    if (editingId) return
    setReply({ rootId: target.parentCommentId ?? target.id, id: target.id, name: target.authorName })
    composer.current?.focus()
  }
  useDiscussionHeadRefresh(path, (query.data?.pages.length ?? 0) > 1)
  // The authorized parent read is already known. Keep the composer in its final position while
  // the discussion loads. If the discussion itself refuses access, never show cached content or a composer.
  if (isUnavailable(query.error) || isUnauthenticated(query.error))
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("unavailable")}
      </p>
    )
  const comments = query.data?.pages.flatMap((page) => page.items).reverse() ?? []
  const known = new Set(comments.map(({ id }) => id))
  const rootPending = pending.filter(({ input }) => !input.parentCommentId && !known.has(input.requestId))
  return (
    <EditingComment.Provider value={{ id: editingId, set: setEditingId, selfImage: session?.user.image }}>
      <section className="mt-3 flex min-w-0 flex-1 flex-col gap-4 border-t pt-4" aria-labelledby="discussion-title">
        {path.kind === "posts" && query.data ? (
          <PostReactions path={path} reactions={query.data.pages[0]?.postReactions ?? []} />
        ) : path.kind === "posts" && !query.isError ? (
          <Skeleton className="h-8 w-12" />
        ) : null}
        <h2 id="discussion-title" className="font-heading text-lg font-semibold">
          {t("title")}
        </h2>
        {!query.data ? (
          query.isError ? (
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t("retry")}
            </Button>
          ) : (
            <div role="status" aria-label={t("loading")} className="flex flex-col gap-3">
              {[0, 1].map((i) => (
                <div key={i} className="flex gap-3" aria-hidden="true">
                  <Skeleton className="size-11 shrink-0 rounded-full" />
                  <div className="flex min-w-0 flex-1 flex-col gap-2 py-1">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}
        {query.data && comments.length === 0 && rootPending.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : null}
        {query.hasNextPage ? (
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage || editingId !== null}
            onClick={() => void query.fetchNextPage()}
          >
            {t(query.isFetchNextPageError ? "retry" : "earlier")}
          </Button>
        ) : null}
        {comments.map((comment) => (
          <CommentThread
            key={comment.id}
            path={path}
            comment={comment}
            reply={reply}
            onReply={onReply}
            pending={pending.filter(({ input }) => input.parentCommentId === comment.id)}
            pendingActions={pendingActions}
          />
        ))}
        {rootPending.map((item) => (
          <PendingComment key={item.input.requestId} path={path} item={item} actions={pendingActions} />
        ))}
      </section>
      <DetailFooter>
        <CommentComposer
          key={path.parentId}
          path={path}
          reply={reply}
          composer={composer}
          draftControl={draftControl}
          onSubmit={(input) => {
            if (editingId) return
            create.mutate(input)
            setReply(null)
            // When writing from the top of a long Post, bring the new row above the composer.
            requestAnimationFrame(() => {
              const element = document.getElementById(`pending-comment-${input.requestId}`)
              const bottom = composer.current?.getBoundingClientRect()?.top ?? window.innerHeight
              if (element && element.getBoundingClientRect().bottom > bottom)
                element.scrollIntoView({ block: "center", behavior: "instant" })
            })
          }}
          clearReply={() => setReply(null)}
        />
      </DetailFooter>
    </EditingComment.Provider>
  )
}

function PostReactions({ path, reactions }: { path: Parent; reactions: ReactionCount[] }) {
  const t = useTranslations("Discussion")
  const { id: editingId } = useContext(EditingComment)
  const account = sessionScope(useSession())
  const mutation = useMutation(postReactionMutation(path, account))
  const pending = useMutationState({
    filters: { mutationKey: postReactionMutationKey(path.parentId, account), status: "pending" },
    select: (mutation) => mutation.state.variables as PostReactionChoice
  })
  return (
    <div className="min-w-0">
      <ReactionBar
        reactions={optimisticPostReactions(reactions, pending)}
        disabled={!account || editingId !== null}
        onToggle={(emoji, active) => {
          if (!editingId) mutation.mutate({ emoji, active })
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

function Reactions({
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

function CommentThread({
  path,
  comment,
  reply,
  onReply,
  pending,
  pendingActions
}: {
  path: Parent
  comment: DiscussionComment
  reply: ReplyTarget | null
  onReply: (comment: DiscussionComment) => void
  pending: PendingCreate[]
  pendingActions: PendingActions
}) {
  const t = useTranslations("Discussion")
  const [expanded, setExpanded] = useState(false)
  const { id: editingId } = useContext(EditingComment)
  const activeReply = reply?.rootId === comment.id
  const showThread = expanded || activeReply || pending.length > 0
  const replyCount = comment.replyCount + pending.filter(({ status }) => status === "pending").length
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Comment
        path={path}
        comment={comment}
        onReply={(target) => {
          setExpanded(true)
          onReply(target)
        }}
      />
      {replyCount > 0 && !showThread && editingId !== comment.id ? (
        <Button
          className="ml-13 w-fit text-muted-foreground"
          size="sm"
          variant="ghost"
          type="button"
          aria-expanded={false}
          disabled={editingId !== null}
          onClick={() => {
            if (!editingId) setExpanded(true)
          }}
        >
          {t("showReplies", { count: replyCount })}
        </Button>
      ) : null}
      {showThread ? (
        <ReplyThread path={path} root={comment} onReply={onReply} pending={pending} pendingActions={pendingActions} />
      ) : null}
    </div>
  )
}

function ReplyThread({
  path,
  root,
  onReply,
  pending,
  pendingActions
}: {
  path: Parent
  root: DiscussionComment
  onReply: (comment: DiscussionComment) => void
  pending: PendingCreate[]
  pendingActions: PendingActions
}) {
  const t = useTranslations("Discussion")
  const { id: editingId } = useContext(EditingComment)
  const query = useInfiniteQuery(discussionQuery(path, root.id))
  useDiscussionHeadRefresh(path, (query.data?.pages.length ?? 0) > 1, root.id)
  const refused = isUnavailable(query.error) || isUnauthenticated(query.error)
  const replies = refused ? [] : (query.data?.pages.flatMap((page) => page.items).reverse() ?? [])
  const known = new Set(replies.map(({ id }) => id))
  return (
    <div className="ml-7 flex min-w-0 flex-col gap-3 pl-3">
      {!query.data || refused ? (
        query.isError ? (
          <Button
            className="self-start"
            size="sm"
            variant="outline"
            disabled={editingId !== null}
            onClick={() => void query.refetch()}
          >
            {t("retryReplies")}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground" role="status">
            {t("loadingReplies")}
          </p>
        )
      ) : null}
      {query.hasNextPage && !refused ? (
        <Button
          className="self-start"
          size="sm"
          variant="outline"
          disabled={query.isFetchingNextPage || editingId !== null}
          onClick={() => void query.fetchNextPage()}
        >
          {t(query.isFetchNextPageError ? "retryReplies" : "earlierReplies")}
        </Button>
      ) : null}
      {replies.map((reply) => (
        <Comment key={reply.id} path={path} comment={reply} onReply={onReply} />
      ))}
      {!refused
        ? pending
            .filter(({ input }) => !known.has(input.requestId))
            .map((item) => (
              <PendingComment key={item.input.requestId} path={path} item={item} actions={pendingActions} />
            ))
        : null}
    </div>
  )
}

function PendingComment({ path, item, actions }: { path: Parent; item: PendingCreate; actions: PendingActions }) {
  const t = useTranslations("Discussion")
  const common = useTranslations("Common")
  const { id: editingId } = useContext(EditingComment)
  const member = useSession()?.user
  if (!member) return null
  const { input, status } = item
  return (
    <article
      id={`pending-comment-${input.requestId}`}
      data-comment-pending={status}
      className="flex min-w-0 gap-3 text-sm"
      aria-busy={status === "pending"}
    >
      <MemberAvatar
        name={member.name}
        image={member.image ?? null}
        immediate
        className={input.parentCommentId ? "size-9 shrink-0" : "size-11 shrink-0"}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <header className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium wrap-anywhere">{member.name}</span>
          <span className="text-xs text-muted-foreground">{common("justNow")}</span>
        </header>
        <p className="whitespace-pre-wrap wrap-anywhere">
          <InlineReferenceText text={input.text} self={parentReference(path)} />
        </p>
        {status === "pending" ? (
          <span role="status" className="sr-only">
            {t("sending")}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <span role="alert" className="text-xs text-destructive">
              {t("sendFailed")}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editingId !== null}
              onClick={() => actions.retry(input)}
            >
              {t("retrySend")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editingId !== null}
              onClick={() => actions.restore(input)}
            >
              {t("restoreText")}
            </Button>
          </div>
        )}
      </div>
    </article>
  )
}

function CommentComposer({
  path,
  reply,
  composer,
  draftControl,
  clearReply,
  onSubmit
}: {
  path: Parent
  reply: ReplyTarget | null
  composer: React.RefObject<ReferenceTextFieldHandle | null>
  draftControl: React.RefObject<DraftControl | null>
  clearReply: () => void
  onSubmit: (input: CreateCommentInput) => void
}) {
  const t = useTranslations("Discussion")
  const name = useSession()?.user.name
  const [text, setText] = useState("")
  const { id: editingId } = useContext(EditingComment)
  useImperativeHandle(
    draftControl,
    () => ({
      restore(value) {
        if (text.trim()) return false
        setText(value)
        composer.current?.focus()
        return true
      }
    }),
    [text, composer]
  )
  const label = reply?.name ? t("replyTo", { name: reply.name }) : reply ? t("replyLabel") : t("label")
  return (
    <form
      data-comment-composer=""
      className="sticky z-10 -mx-4 mt-auto flex min-w-0 flex-col gap-1 border-t bg-background px-4 py-2 bottom-0 max-md:bottom-[max(var(--quick-access-visible-offset,var(--bottom-bar-offset,0px)),var(--mobile-keyboard-inset,0px))] sm:mx-0 sm:px-0"
      aria-label={t("composer")}
      onSubmit={(event) => {
        event.preventDefault()
        const sent = text.trim()
        if (!sent || editingId) return
        onSubmit({
          requestId: crypto.randomUUID(),
          text: sent,
          submittedAt: Date.now(),
          parentCommentId: reply?.rootId,
          replyTo: reply?.id,
          replyName: reply?.name
        })
        setText("")
      }}
    >
      {reply ? (
        <div className="flex items-center justify-between gap-2 px-2 text-xs text-muted-foreground">
          <span className="truncate">{label}</span>
          <Button
            variant="ghost"
            type="button"
            size="icon-sm"
            aria-label={t("cancelReply")}
            disabled={editingId !== null}
            onClick={clearReply}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <div className="relative">
        <ReferenceTextField
          ref={composer}
          aria-label={label}
          placeholder={name ? t("commentAs", { name }) : t("label")}
          value={text}
          disabled={editingId !== null}
          onChange={setText}
          showNotificationHint={false}
          exclude={parentReference(path)}
          maxLength={COMMENT_MAX_LENGTH}
          className="min-h-11 max-h-32 rounded-3xl py-2.5 pr-12 leading-6 overflow-y-auto"
        />
        <Button
          type="submit"
          size="icon-sm"
          aria-label={t(reply ? "submitReply" : "submit")}
          title={t(reply ? "submitReply" : "submit")}
          className="absolute right-1.5 bottom-1.5 rounded-full"
          onPointerDown={(event) => event.preventDefault()}
          disabled={!text.trim() || editingId !== null}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
    </form>
  )
}

function Comment({
  path,
  comment,
  onReply
}: {
  path: Parent
  comment: DiscussionComment
  onReply: (comment: DiscussionComment) => void
}) {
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
  if (remove.isPending)
    return comment.replyCount ? (
      <article aria-busy="true" className="ml-13 text-sm italic text-muted-foreground">
        {t("removing")}
      </article>
    ) : null
  if (comment.deleted) return <article className="ml-13 text-sm italic text-muted-foreground">{t("deleted")}</article>
  return (
    <article className="flex min-w-0 gap-3 text-sm">
      <MemberAvatar
        name={name}
        image={comment.canEdit ? (selfImage ?? comment.authorImage) : comment.authorImage}
        immediate={comment.canEdit}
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
          ) : comment.editedAt ? (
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
          <PressHold anchor={anchor} disabled={menuLocked} onHold={() => setActionsOpen(true)}>
            <InlineReferenceText text={displayText} self={parentReference(path)} />
          </PressHold>
        )}
        {!editing ? (
          <div className="flex flex-wrap items-center gap-1">
            <Reactions
              path={path}
              commentId={comment.id}
              reactions={comment.reactions}
              parentCommentId={comment.parentCommentId ?? undefined}
              picker={{
                open: actionsOpen && !menuLocked,
                onOpenChange: (open) => setActionsOpen(open && !menuLocked),
                anchor,
                actionLabel: t("actions"),
                actions: (
                  <div className="flex flex-wrap gap-1 border-t pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="flex-1"
                      disabled={menuLocked}
                      onClick={() => {
                        closeActions()
                        if (!menuLocked) onReply(comment)
                      }}
                    >
                      <ReplyIcon aria-hidden="true" />
                      {t("reply")}
                    </Button>
                    {comment.canEdit ? (
                      <Button type="button" variant="ghost" size="sm" disabled={menuLocked} onClick={beginEdit}>
                        <PencilIcon aria-hidden="true" />
                        {t("edit")}
                      </Button>
                    ) : null}
                    {comment.canDelete ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        disabled={menuLocked}
                        onClick={() => {
                          closeActions()
                          if (!menuLocked) setDeleting(true)
                        }}
                      >
                        <Trash2Icon aria-hidden="true" />
                        {t("remove")}
                      </Button>
                    ) : null}
                  </div>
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
    </article>
  )
}

function CommentForm({
  path,
  initialText,
  failed,
  submit,
  close
}: {
  path: Parent
  initialText: string
  failed: boolean
  submit: (value: string) => void
  close: () => void
}) {
  const t = useTranslations("Discussion")
  const form = useAppForm({
    defaultValues: { text: initialText },
    onSubmit: ({ value }) => {
      if (value.text.trim()) submit(value.text.trim())
    }
  })
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="text">
        {(field) => (
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("editLabel")}</span>
            <ReferenceTextField
              aria-label={t("editLabel")}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              maxLength={COMMENT_MAX_LENGTH}
              showNotificationHint={false}
              exclude={parentReference(path)}
              className="min-h-20 max-h-40 overflow-y-auto rounded-xl"
            />
          </div>
        )}
      </form.Field>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          {t("cancel")}
        </Button>
        <form.Subscribe selector={(state) => state.values.text.trim().length === 0}>
          {(empty) => (
            <Button type="submit" disabled={empty}>
              {t("save")}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  )
}
