import { expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import { postCommandFailure, unpublishPostMutation } from "./mutations"
import { editablePostQuery, postQuery } from "./queries"

function answered(status: number, error?: unknown) {
  return { response: new Response(null, { status }), error }
}

test("recall and discard name their own failure", () => {
  expect(postCommandFailure(answered(409, { code: "POST_CHANGED" }), "unpublish").kind).toBe("commandConflict")
  expect(postCommandFailure(answered(500), "unpublish").kind).toBe("unpublishFailed")
  expect(postCommandFailure({}, "discard").kind).toBe("discardFailed")
  expect(postCommandFailure(answered(403), "discard").kind).toBe("writeUnauthorized")
})

test("recall drops only that Post's cached editor before the next navigation", async () => {
  const client = new QueryClient()
  const id = crypto.randomUUID()
  const editorKey = [...editablePostQuery(id).queryKey]
  const otherEditorKey = [...editablePostQuery(crypto.randomUUID()).queryKey]
  const readerKey = [...postQuery(id).queryKey]
  const old = { post: { revision: 3, state: "published" } }
  client.setQueryData(editorKey, old)
  client.setQueryData(otherEditorKey, old)
  client.setQueryData(readerKey, { revision: 3 })

  await unpublishPostMutation(id).onSuccess?.({ id, revision: 4, unpublishedTo: "own" }, { revision: 3 }, undefined, {
    client,
    meta: undefined,
    mutationKey: undefined
  })

  expect(client.getQueryData(editorKey)).toBeUndefined()
  expect(client.getQueryState(readerKey)?.isInvalidated).toBe(true)
  expect(client.getQueryData(otherEditorKey)).toEqual(old)
  // The route loader uses static reads: it must now fetch the new revision before a form starts.
  const draft = { post: { revision: 4, state: "draft" } }
  expect(await client.query({ queryKey: editorKey, queryFn: async () => draft, staleTime: "static" })).toEqual(draft)
})
