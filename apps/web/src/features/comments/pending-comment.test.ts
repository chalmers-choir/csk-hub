import { expect, test } from "bun:test"
import { createCommentMutation } from "./mutations"
import { pendingCreates, type CreateCommentInput } from "./pending-comment"

const input = (id: string): CreateCommentInput => ({ requestId: id, text: id, submittedAt: 1 })
test("retry replaces only its own failed operation and success removes its pending copy", () => {
  const first = { input: input("first"), status: "error" as const, attempt: 1 }
  const second = { input: input("second"), status: "error" as const, attempt: 2 }
  const retry = { ...first, status: "pending" as const, attempt: 3 }
  expect(pendingCreates([first, second, retry])).toEqual([retry, second])
  expect(pendingCreates([first, second, retry, { ...retry, status: "success", attempt: 4 }])).toEqual([second])
})

test("a failed comment isn't discarded after a while, so its text can still be restored", () => {
  const { gcTime } = createCommentMutation({ kind: "posts", parentId: "post" }, "account")
  expect(gcTime).toBe(Number.POSITIVE_INFINITY)
})
