import { describe, expect, mock, test } from "bun:test"
import { MutationObserver, noop, onlineManager } from "@tanstack/react-query"
import { ApiRequestError } from "@/core/api-client/result"
import { createQueryClient } from "./query-client"

describe("the app's query client", () => {
  test.each([403, 404])("drops cached data when a background refresh returns %s", async (status) => {
    const client = createQueryClient()
    const queryKey = ["cached-read"]
    client.setQueryData(queryKey, { title: "Previously visible" })

    const error = new ApiRequestError(status, { code: "NOT_FOUND" })
    await client.query({ queryKey, queryFn: () => Promise.reject(error) }).catch(noop)

    expect(client.getQueryData(queryKey)).toBeUndefined()
    expect(client.getQueryState(queryKey)?.error).toBe(error)
  })

  test("does not retry a refused read, and never refetches on focus", async () => {
    const client = createQueryClient()
    const queryFn = mock(() => Promise.reject(new ApiRequestError(404, { code: "NOT_FOUND" })))

    await client.query({ queryKey: ["missing"], queryFn }).catch(noop)

    expect(queryFn).toHaveBeenCalledTimes(1)
    expect(client.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false)
  })

  test("sends a write while offline, so it fails at once instead of waiting for reconnect", async () => {
    const client = createQueryClient()
    const mutationFn = mock(() => Promise.reject(new Error("Failed to fetch")))
    onlineManager.setOnline(false)
    try {
      const mutation = new MutationObserver(client, { mutationFn })
      const sent = mutation.mutate(undefined).catch((error: Error) => error.message)
      await Promise.resolve()

      expect(mutation.getCurrentResult().isPaused).toBe(false)
      expect(mutationFn).toHaveBeenCalledTimes(1)
      expect(await sent).toBe("Failed to fetch")
    } finally {
      onlineManager.setOnline(true)
    }
  })
})
