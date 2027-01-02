import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { discardDraft, setPostPin, unpublishPost } from "@csk-hub/api-client"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import type { ApiResult } from "@/core/api-client/result"
import { CommandError } from "@/shared/forms/command-state"
import { editablePostQuery, postsQueryKey } from "./queries"

/** Confirmed in a dialog rather than a form. */
export type PostCommand = "unpublish" | "discard"

export type PostCommandError =
  | "writeUnauthorized"
  | "unpublishFailed"
  | "discardFailed"
  | "postUnavailable"
  | "commandConflict"

export type Saved = { id: string; revision: number }
type Recalled = Saved & { unpublishedTo: "own" | "author" | "group" }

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

export function refreshPosts(_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) {
  void client.invalidateQueries({ queryKey: postsQueryKey })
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
    onSuccess: (data, input, context, mutationContext) => {
      // A recalled Post's editor has a new stage, permissions and revision. The next editor
      // must load that copy before mounting; merely marking the old published editor stale
      // would let its form freeze the old revision while the read refreshes in the background.
      mutationContext.client.removeQueries({ queryKey: editablePostQuery(postId).queryKey, exact: true })
      refreshPostsWithout(postId)(data, input, context, mutationContext)
    }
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
      const result = await setPostPin({ path: { postId }, body: { ...body, locale: activeContentLocale() } })
      if (result.response?.ok) return null
      if (result.error?.code === "POST_PIN_LIMIT" && result.error.replacement) return result.error.replacement
      throw new CommandError(result.response?.status === 403 ? "writeUnauthorized" : "pinFailed")
    },
    onSuccess: (candidate, input, context, mutationContext) => {
      if (candidate === null) refreshPosts(candidate, input, context, mutationContext)
    }
  })
}
