import { beforeEach, expect, mock, test } from "bun:test"

const addPasskey = mock()
const updatePasskey = mock()
const deletePasskey = mock()

mock.module("@/core/auth/auth-client", () => ({
  authClient: { passkey: { addPasskey, updatePasskey, deletePasskey } }
}))

import { changePasskey } from "./change-passkey"

beforeEach(() => {
  for (const endpoint of [addPasskey, updatePasskey, deletePasskey]) {
    endpoint.mockReset().mockResolvedValue({ error: null })
  }
})

test("a passkey's name is optional when it is added", async () => {
  await changePasskey({ type: "add", name: "  " })
  expect(addPasskey).toHaveBeenCalledWith({ name: undefined })
})

test("a passkey is renamed to a trimmed name, and never to an empty one", async () => {
  await changePasskey({ type: "rename", id: "passkey-1", name: "  Work laptop  " })
  await expect(changePasskey({ type: "rename", id: "passkey-1", name: "  " })).rejects.toMatchObject({
    kind: "nameRequired"
  })

  expect(updatePasskey.mock.calls).toEqual([[{ id: "passkey-1", name: "Work laptop" }]])
})

test("a refused change and a lost connection fail the same way", async () => {
  deletePasskey.mockResolvedValueOnce({ error: { message: "Refused." } })
  await expect(changePasskey({ type: "delete", id: "passkey-1" })).rejects.toMatchObject({ kind: "deleteFailed" })

  deletePasskey.mockRejectedValueOnce(new Error("Network unavailable"))
  await expect(changePasskey({ type: "delete", id: "passkey-1" })).rejects.toMatchObject({ kind: "deleteFailed" })
})
