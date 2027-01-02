import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { POST_TITLE_MAX_LENGTH } from "@csk-hub/shared/features/posts/compose/schemas"
import { createPost, editPublishedPost, type RichTextDocument, saveDraft } from "@csk-hub/api-client"
import { type PostFormInput, postFormSchema } from "@csk-hub/shared/features/posts/compose/schemas"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { mutationOptions } from "@tanstack/react-query"
import { type ApiResult, errorKind } from "@/core/api-client/result"
import { CommandError } from "@/shared/forms/command-state"
import { refreshPosts, type Saved } from "../mutations"
import type { PostAddress } from "./post-address"

/*
 * Saves from the Post form. They check the body against the editor's large schema, so they are kept apart from
 * the mutations that pages showing Posts use.
 */

/** What the Post form holds. `body` is the editor's document, or nothing before a word is written. */
export type TranslationForm = { locale: Locale; title: string; body: RichTextDocument | undefined }
export type PostFormValues = {
  title: string
  body: RichTextDocument | undefined
  originalLocale: Locale
  translations: TranslationForm[]
} & PostAddress

/**
 * A save from the Post form. `publish` is set by the Publish button; anything else keeps a draft.
 * An existing Post's save carries the revision the editor was loaded from.
 */
export type PostSave = PostFormValues & { publish: boolean; revision?: number }

export type PostFormError = "formInvalid" | "writeUnauthorized" | "saveFailed" | "postUnavailable" | "editConflict"

/** A refused save, and what the form marks beside its fields. */
export class PostFormFailure extends CommandError<PostFormError> {
  constructor(
    kind: PostFormError,
    readonly details: {
      /** The incomplete audience rows. */
      targetErrors?: number[]
      /** Set when a publish has no audience, so the Audience field shows why. */
      audienceRequired?: true
    } = {}
  ) {
    super(kind)
  }
}

type Issue = { path: (string | number)[]; code: string }

function validationIssues(error: unknown): Issue[] {
  if (typeof error === "object" && error && "issues" in error && Array.isArray(error.issues)) return error.issues
  return []
}

/** The incomplete audience rows a validation failure points at. */
function incompleteTargets(issues: Issue[]) {
  return issues.flatMap((issue) =>
    issue.code === validationMessageIds.audienceTargetIncomplete &&
    issue.path[0] === "targets" &&
    typeof issue.path[1] === "number"
      ? [issue.path[1]]
      : []
  )
}

/** A refused write as the form reports it. Validation the browser missed is reported like its own. */
export function postFormFailure(result: ApiResult<unknown>): PostFormFailure {
  const status = result.response?.status
  if (status === 400) {
    const issues = validationIssues(result.error)
    const targetErrors = incompleteTargets(issues)
    const audienceRequired = issues.some((issue) => issue.code === validationMessageIds.audienceRequired)
    return new PostFormFailure("formInvalid", {
      ...(targetErrors.length ? { targetErrors } : {}),
      ...(audienceRequired ? { audienceRequired: true as const } : {})
    })
  }
  return new PostFormFailure(
    status === 403
      ? "writeUnauthorized"
      : status === 404
        ? "postUnavailable"
        : status === 409 && errorKind(result.error) === "post-changed"
          ? "editConflict"
          : "saveFailed"
  )
}

/**
 * Checks the form before sending: a publish, or an edit of a published Post, must name an
 * audience; drafts may not. The API checks all of this again.
 */
function validated(
  {
    title,
    body,
    originalLocale,
    translations,
    publisherGroupId,
    visibility,
    audienceAll,
    audienceMembership,
    targets
  }: PostFormValues,
  audienceRequired: boolean
) {
  const input = postFormSchema.safeParse({
    title,
    body: body ? JSON.stringify(body) : "",
    publisherGroupId: publisherGroupId ?? "",
    visibility,
    audienceAll,
    audienceMembership,
    targets
  })
  if (!input.success) {
    const targetErrors = input.error.issues.flatMap((issue) =>
      issue.message === validationMessageIds.audienceTargetIncomplete && typeof issue.path[1] === "number"
        ? [issue.path[1]]
        : []
    )
    throw new PostFormFailure("formInvalid", targetErrors.length ? { targetErrors } : {})
  }
  if (audienceRequired && !input.data.audienceAll && input.data.targets.length === 0)
    throw new PostFormFailure("formInvalid", { audienceRequired: true })
  const seen = new Set([originalLocale])
  const variants = translations.map((variant) => {
    const title = variant.title.trim()
    const body = variant.body && postDocument.parse(JSON.stringify(variant.body))
    if (!body || !title || title.length > POST_TITLE_MAX_LENGTH || seen.has(variant.locale))
      throw new PostFormFailure("formInvalid")
    seen.add(variant.locale)
    return { locale: variant.locale, title, body }
  })
  return { ...requestBody(input.data), originalLocale, translations: variants }
}

function requestBody({
  title,
  body,
  publisherGroupId,
  visibility,
  audienceAll,
  audienceMembership,
  targets
}: PostFormInput) {
  return {
    title,
    body: body as RichTextDocument,
    publisherGroupId,
    visibility,
    audienceAll,
    audienceMembership,
    targets
  }
}

async function write<T>(call: () => Promise<ApiResult<T>>): Promise<T> {
  let result: ApiResult<T>
  try {
    result = await call()
  } catch {
    throw new PostFormFailure("saveFailed")
  }
  if (!result.response?.ok || !result.data) throw postFormFailure(result)
  return result.data
}

/** An existing Post's write always carries the revision the editor was loaded from. */
function revisionOf(revision: number | undefined, failure: () => Error) {
  if (revision === undefined) throw failure()
  return revision
}

/** Creates a draft, or publishes at once. */
export const createPostMutation = mutationOptions<Saved, PostFormFailure, PostSave>({
  mutationFn: async ({ publish, revision: _revision, ...values }) => {
    const body = validated(values, publish)
    return write(() => createPost({ body: { ...body, publish } }))
  },
  onSuccess: refreshPosts
})

/** Saves the unpublished Post, or publishes it. */
export function saveDraftMutation(postId: string) {
  return mutationOptions<Saved, PostFormFailure, PostSave>({
    mutationFn: async ({ publish, revision, ...values }) => {
      const current = revisionOf(revision, () => new PostFormFailure("editConflict"))
      const body = validated(values, publish)
      return write(() =>
        saveDraft({
          path: { postId },
          body: { ...body, publish, revision: current }
        })
      )
    },
    onSuccess: refreshPosts
  })
}

/** Readers see the change at once. */
export function editPublishedPostMutation(postId: string) {
  return mutationOptions<Saved, PostFormFailure, PostSave>({
    mutationFn: async ({ publish: _publish, revision, ...values }) => {
      const current = revisionOf(revision, () => new PostFormFailure("editConflict"))
      const body = validated(values, true)
      return write(() =>
        editPublishedPost({
          path: { postId },
          body: { ...body, revision: current }
        })
      )
    },
    onSuccess: refreshPosts
  })
}
