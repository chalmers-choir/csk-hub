import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { ACTIVE_ONLY, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { Link, type LinkOptions, useNavigate } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { Alert, AlertAction, AlertDescription } from "@/shared/ui/base/alert"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { LeaveUnsavedFormDialog } from "@/shared/ui/LeaveUnsavedFormDialog"
import type { PostCommandError } from "../mutations"
import type { PostFormFailure, PostFormValues, PostSave } from "./save-post"
import { ConfirmPostCommand } from "./ConfirmPostCommand"
import { PostEditor, PostFields } from "./PostEditor"
import type { PostComposeOptions } from "./post-address"
import { type PostStage, SubmitButtons } from "./SubmitButtons"
import { type UnsavedPost, useUnsavedPost } from "./use-unsaved-post"

type Saved = { id: string; revision: number }

type PostFormProps = {
  mutation: UseMutationOptions<Saved, PostFormFailure, PostSave>
  /**
   * Moves the Member on after a save, such as opening the published Post, and resolves once they
   * have left. Without a way out it answers nothing, and the editor stays open on the saved draft.
   */
  onSaved: (saved: Saved, publish: boolean) => Promise<void> | undefined
  stage: PostStage
  canPublish?: boolean
  initial?: UnsavedPost & { revision?: number; identityFixed?: boolean }
  header?: ReactNode
  /** Throws the draft away from its header, and leaves for the feed. */
  discard?: { mutation: UseMutationOptions<unknown, CommandError<PostCommandError>, { revision: number }> }
  options: PostComposeOptions
  /**
   * Where unsaved changes are kept across a reload: the Post ID or publisher-specific slot, and the
   * version of the Post the form was loaded from.
   */
  unsaved: { slot: string; version: string }
  /** Where Cancel leads. */
  cancel: LinkOptions
}

const NOTHING_WRITTEN = {
  title: "",
  body: undefined,
  publisherGroupId: null,
  audienceAll: false,
  audienceMembership: ACTIVE_ONLY,
  visibility: NOBODY_ELSE,
  targets: []
}

export function PostForm({
  mutation: mutationOptions,
  onSaved,
  stage,
  canPublish = true,
  initial: latestInitial,
  header,
  discard,
  options,
  unsaved: storage,
  cancel
}: PostFormProps) {
  const t = useTranslations("Posts")
  const common = useTranslations("Common")
  const navigate = useNavigate()
  // Keep the loaded revision while this editor is open: background activity must not replace unsaved work.
  const [initial, setInitial] = useState(latestInitial)
  const mutation = useMutation(mutationOptions)
  const [leaving, setLeaving] = useState(false)
  const unsaved = useUnsavedPost({
    ...storage,
    version: initial?.revision === undefined ? storage.version : String(initial.revision),
    initial: initial ?? { ...NOTHING_WRITTEN, originalLocale: activeContentLocale(), translations: [] }
  })
  const failure = mutation.error
  const pending = mutation.isPending || leaving
  const showsRestored = unsaved.restored !== null && mutation.status !== "error" && mutation.status !== "success"
  const pendingIntent = pending ? (mutation.variables?.publish ? "publish" : "draft") : undefined

  function save(values: PostFormValues, publish: boolean) {
    unsaved.saving()
    // A failure keeps the form, and the copy, for the next attempt.
    mutation.mutate(
      { ...values, publish, revision: initial?.revision },
      {
        onSuccess: async (saved) => {
          const leave = onSaved(saved, publish)
          if (leave) {
            setLeaving(true)
            await leave
            return
          }
          // Only our own successful save advances this editor's baseline. Other saves produce a conflict.
          setInitial({ ...values, revision: saved.revision, identityFixed: initial?.identityFixed })
          unsaved.saved()
        },
        onError: () => unsaved.saveFailed()
      }
    )
  }

  // A form that holds the copy kept before a reload, or else the Post as saved. A restored copy
  // arrives after the fields have mounted, and the editor only reads its default once, so the
  // form starts over whenever the copy comes or goes, or a save moves the baseline.
  const startedFrom = unsaved.restored ?? initial
  return (
    <>
      <LeaveUnsavedFormDialog leaving={unsaved.leaving} />
      {header ? (
        <div className="flex flex-wrap items-start justify-between gap-4">
          {header}
          {discard && initial?.revision !== undefined ? (
            <ConfirmPostCommand
              revision={initial.revision}
              command="discard"
              mutation={discard.mutation}
              // The Post is gone, so its unsaved edits have nothing left to save into.
              onDone={() => navigate({ to: "/news", ignoreBlocker: true })}
            />
          ) : null}
        </div>
      ) : null}
      <PostEditor
        key={`${initial?.revision ?? "new"}-${unsaved.restored ? "restored" : "saved"}`}
        startFrom={{
          title: startedFrom?.title ?? "",
          body: startedFrom?.body,
          originalLocale: startedFrom?.originalLocale ?? activeContentLocale(),
          translations: startedFrom?.translations ?? [],
          publisherGroupId: initial?.publisherGroupId ?? null,
          visibility: startedFrom?.visibility ?? initial?.visibility ?? NOBODY_ELSE,
          audienceAll: startedFrom?.audienceAll ?? false,
          audienceMembership: startedFrom?.audienceMembership ?? initial?.audienceMembership ?? ACTIVE_ONLY,
          targets: startedFrom?.targets ?? []
        }}
        onSave={save}
      >
        {(form) => (
          <>
            {showsRestored ? <RestoredNotice onDiscard={unsaved.discard} /> : null}
            <PostFields
              form={form}
              options={options}
              identityFixed={initial?.identityFixed ?? false}
              unsaved={unsaved}
              failure={failure}
            />
            <FieldError>{failure ? t(failure.kind) : undefined}</FieldError>
            {failure?.kind === "editConflict" ? (
              <Link
                to="/news/$postId/edit"
                params={{ postId: storage.slot }}
                target="_blank"
                rel="noopener"
                className={buttonVariants({ variant: "outline" })}
              >
                {t("openLatest")}
              </Link>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <SubmitButtons stage={stage} canPublish={canPublish} pending={pending} pendingIntent={pendingIntent} />
              <Link {...cancel} className={buttonVariants({ variant: "ghost" })}>
                {common("cancel")}
              </Link>
            </div>
            {!canPublish ? <p className="text-sm text-muted-foreground">{t("cannotRepublish")}</p> : null}
          </>
        )}
      </PostEditor>
    </>
  )
}

function RestoredNotice({ onDiscard }: { onDiscard: () => void }) {
  const t = useTranslations("Posts")

  return (
    <Alert>
      <AlertDescription>{t("unsavedRestored")}</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" onClick={onDiscard}>
          {t("discardUnsaved")}
        </Button>
      </AlertAction>
    </Alert>
  )
}
