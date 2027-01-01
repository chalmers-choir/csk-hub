import {
  createPost,
  discardDraft,
  editPublishedPost,
  type RichTextDocument,
  saveDraft,
  setPostPin,
  unpublishPost
} from "@csk-hub/api-client"
import { type PostFormInput, postFormSchema } from "@csk-hub/shared/features/posts/compose/schemas"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import { type ApiResult, errorKind } from "@/core/api-client/result"
import { CommandError } from "@/shared/forms/command-state"
import type { PostAddress } from "./compose/post-address"
import { postsQueryKey } from "./queries"

/** What the Post form holds. `body` is the editor's document, or nothing before a word is written. */
export type PostFormValues = { title: string; body: RichTextDocument | undefined } & PostAddress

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

/** Confirmed in a dialog rather than a form. */
export type PostCommand = "unpublish" | "discard"

export type PostCommandError =
  | "writeUnauthorized"
  | "unpublishFailed"
  | "discardFailed"
  | "postUnavailable"
  | "commandConflict"

type Saved = { id: string; revision: number }
type Recalled = Saved & { unpublishedTo: "own" | "author" | "group" }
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

/** A refused confirmation as the dialog reports it. */
export function postCommandFailure(result: ApiResult<unknown>, command: PostCommand): CommandError<PostCommandError> {
  const status = result.response?.status
  return new CommandError(
    status === 403
      ? "writeUnauthorized"
      : status === 404
        ? "postUnavailable"
        : status === 409
          ? "commandConflict"
          : command === "unpublish"
            ? "unpublishFailed"
            : "discardFailed"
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
    publisherGroupId,
    visibility,
    audienceAll,
    audienceMembership,
    includeFormer,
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
    includeFormer,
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
  return requestBody(input.data)
}

function requestBody({
  title,
  body,
  publisherGroupId,
  visibility,
  audienceAll,
  audienceMembership,
  includeFormer,
  targets
}: PostFormInput) {
  return {
    title,
    body: body as RichTextDocument,
    publisherGroupId,
    visibility,
    audienceAll,
    audienceMembership,
    includeFormer,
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

function refreshPosts(_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) {
  void client.invalidateQueries({ queryKey: postsQueryKey })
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
          body: { ...body, publish, revision: current, voiceCapabilityTargetsSupported: true }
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
          body: { ...body, revision: current, voiceCapabilityTargetsSupported: true }
        })
      )
    },
    onSuccess: refreshPosts
  })
}

async function confirm<T>(command: PostCommand, call: () => Promise<ApiResult<T>>): Promise<T> {
  let result: ApiResult<T>
  try {
    result = await call()
  } catch {
    throw postCommandFailure({}, command)
  }
  if (!result.response?.ok) throw postCommandFailure(result, command)
  return result.data as T
}

/**
 * Refreshes the Posts reads, except the recalled or discarded Post's own, which stop loading once
 * it is gone: they are only marked stale, for the next time they are shown.
 */
function refreshPostsWithout(postId: string) {
  return (_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) => {
    const own = (queryKey: readonly unknown[]) =>
      (queryKey[1] === "post" || queryKey[1] === "edit") && queryKey[2] === postId
    void client.invalidateQueries({
      queryKey: postsQueryKey,
      predicate: ({ queryKey }) => own(queryKey),
      refetchType: "none"
    })
    void client.invalidateQueries({ queryKey: postsQueryKey, predicate: ({ queryKey }) => !own(queryKey) })
  }
}

/**
 * Recalls personal content to its private Draft, or Group content to its shared recalled state,
 * and answers which unpublished collection received it.
 */
export function unpublishPostMutation(postId: string) {
  return mutationOptions<Recalled, CommandError<PostCommandError>, { revision: number }>({
    mutationFn: ({ revision }) => confirm("unpublish", () => unpublishPost({ path: { postId }, body: { revision } })),
    onSuccess: refreshPostsWithout(postId)
  })
}

/** The row is retained but hidden. */
export function discardDraftMutation(postId: string) {
  return mutationOptions<unknown, CommandError<PostCommandError>, { revision: number }>({
    mutationFn: ({ revision }) => confirm("discard", () => discardDraft({ path: { postId }, body: { revision } })),
    onSuccess: refreshPostsWithout(postId)
  })
}

export type PinCandidate = { postId: string; title: string; pinnedAt: string }

export function postPinMutation(postId: string) {
  return mutationOptions({
    mutationFn: async (body: { pinned: boolean; replacement?: Omit<PinCandidate, "title"> }) => {
      const result = await setPostPin({ path: { postId }, body })
      if (result.response?.ok) return null
      if (result.error?.code === "POST_PIN_LIMIT" && result.error.replacement) return result.error.replacement
      throw new CommandError(result.response?.status === 403 ? "writeUnauthorized" : "pinFailed")
    },
    onSuccess: (candidate, input, context, mutationContext) => {
      if (candidate === null) refreshPosts(candidate, input, context, mutationContext)
    }
  })
}
