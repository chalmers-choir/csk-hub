import { POST_TITLE_MAX_LENGTH } from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { Link, type LinkOptions, useNavigate } from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextEditor } from "@/features/rich-text"
import type { CommandError } from "@/shared/forms/command-state"
import { useAppForm } from "@/shared/forms/form"
import { Alert, AlertAction, AlertDescription } from "@/shared/ui/base/alert"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Field, FieldError, FieldGroup, FieldTitle } from "@/shared/ui/base/field"
import { LeaveUnsavedFormDialog } from "@/shared/ui/LeaveUnsavedFormDialog"
import type { PostCommandError, PostFormFailure, PostFormValues, PostSave } from "../mutations"
import { ConfirmPostCommand } from "./ConfirmPostCommand"
import { PostAddressFields } from "./PostAddressFields"
import type { PostComposeOptions } from "./post-address"
import type { UnsavedPost } from "./use-unsaved-post"
import { useUnsavedPost } from "./use-unsaved-post"

const POST_BODY_LABEL_ID = "post-body-label"

type Saved = { id: string; revision: number }

type PostFormProps = {
  mutation: UseMutationOptions<Saved, PostFormFailure, PostSave>
  /**
   * Moves the Member on after a save, such as opening the published Post, and resolves once they
   * have left. Without a way out it answers nothing, and the editor stays open on the saved draft.
   */
  onSaved: (saved: Saved, publish: boolean) => Promise<void> | undefined
  /** A draft can be saved or published; a published Post can only be saved as it is. */
  stage: "draft" | "published" | "recalled"
  canPublish?: boolean
  initial?: UnsavedPost & { revision?: number; identityFixed?: boolean }
  header?: ReactNode
  /** Throws the draft away from its header, and leaves for the feed. */
  discard?: { mutation: UseMutationOptions<unknown, CommandError<PostCommandError>, { revision: number }> }
  options: PostComposeOptions
  /**
   * Where unsaved changes are kept across a reload: the Post's id, or `"new"`, and the
   * version of the Post the form was loaded from.
   */
  unsaved: { slot: string; version: string }
  /** Where Cancel leads. */
  cancel: LinkOptions
}

const NOTHING_WRITTEN = { title: "", body: undefined, publisherGroupId: null, audienceAll: false, targets: [] }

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
    initial: initial ?? NOTHING_WRITTEN
  })
  const failure = mutation.error
  const pending = mutation.isPending || leaving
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
          publisherGroupId: startedFrom?.publisherGroupId ?? null,
          audienceAll: startedFrom?.audienceAll ?? false,
          targets: startedFrom?.targets ?? []
        }}
        onSave={save}
      >
        {(form) => (
          <>
            {unsaved.restored && mutation.status !== "error" && mutation.status !== "success" ? (
              <Alert>
                <AlertDescription>{t("unsavedRestored")}</AlertDescription>
                <AlertAction>
                  <Button type="button" variant="outline" size="sm" onClick={unsaved.discard}>
                    {t("discardUnsaved")}
                  </Button>
                </AlertAction>
              </Alert>
            ) : null}
            <Card size="sm">
              <CardContent>
                <FieldGroup className="gap-4">
                  <form.Subscribe
                    selector={({ values }) => [values.publisherGroupId, values.audienceAll, values.targets] as const}
                  >
                    {([publisherGroupId, audienceAll, targets]) => (
                      <PostAddressFields
                        value={{ publisherGroupId, audienceAll, targets }}
                        options={options}
                        identityFixed={initial?.identityFixed ?? false}
                        onChange={(address) => {
                          form.setFieldValue("publisherGroupId", address.publisherGroupId)
                          form.setFieldValue("audienceAll", address.audienceAll)
                          form.setFieldValue("targets", address.targets)
                          unsaved.changeAddress(address)
                        }}
                        targetErrors={failure?.details.targetErrors}
                        audienceInvalid={failure?.details.audienceRequired === true}
                      />
                    )}
                  </form.Subscribe>
                  <form.AppField name="title" listeners={{ onChange: ({ value }) => unsaved.changeTitle(value) }}>
                    {(field) => (
                      <field.InputField
                        label={t("titleLabel")}
                        type="text"
                        maxLength={POST_TITLE_MAX_LENGTH}
                        required
                      />
                    )}
                  </form.AppField>
                  <form.Field name="body">
                    {(field) => (
                      <Field className="min-h-48">
                        <FieldTitle id={POST_BODY_LABEL_ID}>{t("bodyLabel")}</FieldTitle>
                        <RichTextEditor
                          onChange={(body) => {
                            field.handleChange(body)
                            unsaved.changeBody(body)
                          }}
                          schema={postDocument}
                          name="body"
                          defaultValue={field.state.value}
                          labelledBy={POST_BODY_LABEL_ID}
                          placeholder={t("bodyPlaceholder")}
                        />
                      </Field>
                    )}
                  </form.Field>
                </FieldGroup>
              </CardContent>
            </Card>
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
            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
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

function usePostForm(startFrom: PostFormValues, onSave: (values: PostFormValues, publish: boolean) => void) {
  return useAppForm({
    defaultValues: startFrom,
    onSubmitMeta: { publish: false },
    onSubmit: ({ value, meta }) => onSave(value, meta.publish)
  })
}

function PostEditor({
  startFrom,
  onSave,
  children
}: {
  startFrom: PostFormValues
  onSave: (values: PostFormValues, publish: boolean) => void
  children: (form: ReturnType<typeof usePostForm>) => ReactNode
}) {
  const form = usePostForm(startFrom, onSave)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        // Pressing Enter in the title submits through the first button, which keeps a draft.
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        void form.handleSubmit({ publish: submitter?.getAttribute("value") === "publish" })
      }}
      className="flex flex-col gap-4"
    >
      {children(form)}
    </form>
  )
}

/**
 * Pressing Enter in the title submits through the first button, so for a draft that is
 * Save draft: publishing only ever happens from the Publish button itself.
 */
function SubmitButtons({
  stage,
  canPublish,
  pending,
  pendingIntent
}: {
  stage: PostFormProps["stage"]
  canPublish: boolean
  pending: boolean
  pendingIntent: "draft" | "publish" | undefined
}) {
  const t = useTranslations("Posts")

  if (stage === "published") {
    return (
      <Button type="submit" disabled={pending}>
        {pending ? t("savingChanges") : t("saveChanges")}
      </Button>
    )
  }

  return (
    <>
      <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>
        {pendingIntent === "draft" ? t("savingDraft") : t(stage === "recalled" ? "saveRecalled" : "saveDraft")}
      </Button>
      {canPublish ? (
        <Button type="submit" name="intent" value="publish" disabled={pending}>
          {pendingIntent === "publish" ? t("publishing") : t("publish")}
        </Button>
      ) : null}
    </>
  )
}

export function PostFormSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <Card size="sm">
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-14 w-full" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-9 w-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-48 w-full" />
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2 border-t pt-3">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-20 rounded-full" />
      </div>
    </div>
  )
}
