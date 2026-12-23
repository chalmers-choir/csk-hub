import { describe, expect, mock, test } from "bun:test"

class MessagingAccessError extends Error {
  constructor(readonly kind: string) {
    super(kind)
  }
}

const requirePermission = mock(async () => ({ userId: "sender", isAdmin: false }))
const requireActiveDirectRecipient = mock()
const resolveActiveDirectCounterpart = mock()
const appendMessage = mock()
const db = { select: mock(), transaction: mock() }

mock.module("@csk-hub/shared/features/messaging/model/messaging-error", () => ({ MessagingAccessError }))
mock.module("./direct-recipient", () => ({ requireActiveDirectRecipient, resolveActiveDirectCounterpart }))
mock.module("./append-message", () => ({ appendMessage }))

const { sendMessage } = await import("./send-message")
const messaging = {
  database: db,
  authorize: requirePermission
} as unknown as import("@/features/messaging/model/context").MessagingContext

describe("sendMessage", () => {
  test("rejects a direct conversation whose counterpart is deactivated", async () => {
    resolveActiveDirectCounterpart.mockRejectedValueOnce(new MessagingAccessError("conversation-recipient-deactivated"))
    const tx = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ kind: "direct" }] }) }) }) }
    db.transaction.mockImplementationOnce((callback: (transaction: typeof tx) => unknown) => callback(tx))

    await expect(
      sendMessage(messaging, { conversationId: "conversation-1", text: "Hello", idempotencyKey: "request-1" })
    ).rejects.toMatchObject({ kind: "conversation-recipient-deactivated" })

    expect(requirePermission).toHaveBeenCalledTimes(1)
    expect(requirePermission).toHaveBeenCalledWith({ action: "app.access" }, tx)
    expect(appendMessage).not.toHaveBeenCalled()
  })
})
