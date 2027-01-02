import { expect, test } from "bun:test"
import type { DiscussionComment } from "@csk-hub/api-client"
import { MutationObserver, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { registerDom } from "@test/dom"
import { sessionQuery, sessionScope, type BrowserSession } from "@/core/auth/session"
import { createCommentKey, usePendingCreates, type CreateCommentInput } from "./pending-comment"
import { discussionQuery, type Parent } from "./queries"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test("a live authoritative row removes its pending copy before the write response arrives", async () => {
  const client = new QueryClient()
  const path: Parent = { kind: "posts", parentId: "post" }
  const session = { user: { id: "member", role: "user" }, session: { id: "session" } } as BrowserSession
  client.setQueryData(sessionQuery.queryKey, session)
  const reply = Promise.withResolvers<void>()
  const observer = new MutationObserver(client, {
    mutationKey: createCommentKey(path, sessionScope(session)),
    mutationFn: (_input: CreateCommentInput) => reply.promise
  })
  const input = { requestId: "request-id", text: "Pending", submittedAt: 1 }
  const item: DiscussionComment = {
    id: input.requestId,
    text: input.text,
    parentCommentId: null,
    deleted: false,
    replyCount: 0,
    authorName: "Member",
    authorImage: null,
    authorIsFormer: false,
    createdAt: new Date(1).toISOString(),
    editedAt: null,
    canEdit: true,
    canDelete: true,
    reactions: []
  }
  function View() {
    return <div>{usePendingCreates(path).length}</div>
  }
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  let writing: Promise<void> | undefined
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <View />
        </QueryClientProvider>
      )
    })
    expect(container.textContent).toBe("0")
    await act(async () => {
      writing = observer.mutate(input)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(container.textContent).toBe("1")
    await act(async () => {
      client.setQueryData(discussionQuery({ kind: "posts", parentId: "another" }).queryKey, {
        pages: [{ items: [item], postReactions: [], nextCursor: null }],
        pageParams: [undefined]
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(container.textContent).toBe("1")
    await act(async () => {
      client.setQueryData(discussionQuery(path).queryKey, {
        pages: [{ items: [item], postReactions: [], nextCursor: null }],
        pageParams: [undefined]
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(observer.getCurrentResult().status).toBe("pending")
    expect(container.textContent).toBe("0")
  } finally {
    await act(async () => {
      reply.resolve()
      await writing
      root.unmount()
    })
    container.remove()
    client.clear()
  }
})
