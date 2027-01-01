import { expect, test } from "bun:test"
import { postCommandFailure } from "./mutations"

function answered(status: number, error?: unknown) {
  return { response: new Response(null, { status }), error }
}

test("recall and discard name their own failure", () => {
  expect(postCommandFailure(answered(409, { code: "POST_CHANGED" }), "unpublish").kind).toBe("commandConflict")
  expect(postCommandFailure(answered(500), "unpublish").kind).toBe("unpublishFailed")
  expect(postCommandFailure({}, "discard").kind).toBe("discardFailed")
  expect(postCommandFailure(answered(403), "discard").kind).toBe("writeUnauthorized")
})
