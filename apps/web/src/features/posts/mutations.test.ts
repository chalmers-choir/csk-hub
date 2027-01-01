import { ACTIVE_ONLY, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { client } from "@csk-hub/api-client"
import { MutationObserver, QueryClient } from "@tanstack/react-query"
import {
  createPostMutation,
  type PostFormFailure,
  type PostSave,
  postCommandFailure,
  postFormFailure
} from "./mutations"

function answered(status: number, error?: unknown) {
  return { response: new Response(null, { status }), error }
}

describe("a refused Post write as the form shows it", () => {
  test("an incomplete audience row is pointed at beside that row", () => {
    const issues = [{ path: ["targets", 2], code: "validation.audienceTargetIncomplete" }]
    const failure = postFormFailure(answered(400, { code: "VALIDATION_FAILED", issues }))
    expect([failure.kind, failure.details]).toEqual(["formInvalid", { targetErrors: [2] }])
  })

  test("a publish without an audience is an Audience error", () => {
    const issues = [{ path: ["targets"], code: "validation.audienceRequired" }]
    const failure = postFormFailure(answered(400, { code: "VALIDATION_FAILED", issues }))
    expect([failure.kind, failure.details]).toEqual(["formInvalid", { audienceRequired: true }])
  })

  test("permission, missing Post, a newer revision and anything else each say what happened", () => {
    expect(postFormFailure(answered(403, { code: "FORBIDDEN" })).kind).toBe("writeUnauthorized")
    expect(postFormFailure(answered(404, { code: "NOT_FOUND" })).kind).toBe("postUnavailable")
    expect(postFormFailure(answered(409, { code: "POST_CHANGED" })).kind).toBe("editConflict")
    expect(postFormFailure(answered(409, { code: "SOMETHING_NEW" })).kind).toBe("saveFailed")
    expect(postFormFailure(answered(500, { code: "INTERNAL" })).kind).toBe("saveFailed")
  })

  test("recall and discard name their own failure", () => {
    expect(postCommandFailure(answered(409, { code: "POST_CHANGED" }), "unpublish").kind).toBe("commandConflict")
    expect(postCommandFailure(answered(500), "unpublish").kind).toBe("unpublishFailed")
    expect(postCommandFailure({}, "discard").kind).toBe("discardFailed")
    expect(postCommandFailure(answered(403), "discard").kind).toBe("writeUnauthorized")
  })
})

describe("a Post written from the form", () => {
  const requests: unknown[] = []
  const original = client.getConfig()
  beforeEach(() => {
    requests.length = 0
    client.setConfig({
      baseUrl: "http://hub.test",
      fetch: Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          requests.push(await new Request(input, init).json())
          return Response.json({ id: "post-1", revision: 1 })
        },
        { preconnect: fetch.preconnect }
      )
    })
  })
  afterEach(() => {
    client.setConfig(original)
  })

  const paragraph = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hej" }] }] }
  const draft: PostSave = {
    title: "Notice",
    body: paragraph,
    publisherGroupId: null,
    audienceMembership: ACTIVE_ONLY,
    visibility: NOBODY_ELSE,
    audienceAll: false,
    targets: [],
    publish: false
  }
  const save = (input: PostSave) => new MutationObserver(new QueryClient(), createPostMutation).mutate(input)

  test("a draft is sent as the form holds it", async () => {
    await expect(save(draft)).resolves.toEqual({ id: "post-1", revision: 1 })
    expect(requests).toEqual([
      {
        title: "Notice",
        body: paragraph,
        publisherGroupId: null,
        audienceMembership: ACTIVE_ONLY,
        visibility: NOBODY_ELSE,
        audienceAll: false,
        targets: [],
        publish: false
      }
    ])
  })

  test("a publish without an audience is refused before it is sent", async () => {
    const refused = await save({ ...draft, publish: true }).then(
      () => undefined,
      (error: PostFormFailure) => error
    )
    expect([refused?.kind, refused?.details]).toEqual(["formInvalid", { audienceRequired: true }])
    expect(requests).toEqual([])
  })
})
