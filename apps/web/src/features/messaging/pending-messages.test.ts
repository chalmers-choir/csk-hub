import { expect, test } from "bun:test"
import { MutationObserver, noop, QueryClient } from "@tanstack/react-query"
import { sendMessageMutation } from "./mutations"
import { forgetArrivedSends } from "./pending-messages"
import type { Conversation } from "./queries"

const conversationId = "conversation"

/** Finishes a send of `text`, which the API stored as `sequence` or whose answer never came back. */
async function send(client: QueryClient, text: string, sequence?: number) {
  const mutationFn = async () => {
    if (sequence === undefined) throw new Error("offline")
    return { conversationId, sequence }
  }
  const options = { ...sendMessageMutation(conversationId), mutationFn, onSuccess: noop, retry: false }
  const observer = new MutationObserver(client, options as unknown as ReturnType<typeof sendMessageMutation>)
  await observer.mutate({ text, idempotencyKey: text }).catch(noop)
}

const kept = (client: QueryClient) =>
  client
    .getMutationCache()
    .getAll()
    .map(({ state }) => (state.variables as { text: string }).text)

const loaded = (newestSequence: number, keys: string[] = []) => ({
  conversationId,
  newestSequence,
  messages: keys.map((idempotencyKey) => ({ idempotencyKey })) as Conversation["messages"]
})

test("sends are forgotten once the Conversation includes them, however many there were", async () => {
  const client = new QueryClient()
  for (let sequence = 1; sequence <= 50; sequence++) await send(client, `${sequence}`, sequence)

  forgetArrivedSends(client, loaded(49))
  expect(kept(client)).toEqual(["50"])
  forgetArrivedSends(client, loaded(50))
  expect(kept(client)).toEqual([])
})

test("a failed send stays until its Message turns out to have arrived, and then doesn't come back", async () => {
  const client = new QueryClient()
  await send(client, "lost")
  await send(client, "answer lost")

  forgetArrivedSends(client, loaded(7, ["answer lost"]))
  expect(kept(client)).toEqual(["lost"])
  // Newer Messages have pushed it out of the loaded ones.
  forgetArrivedSends(client, loaded(90))
  expect(kept(client)).toEqual(["lost"])
})
