import { mentionToken } from "@csk-hub/shared/features/references"
import { expect, test } from "bun:test"
import { mentionText } from "./mention-text"

test("editing around a mention preserves its identity, editing its name removes it", () => {
  const ada = { id: crypto.randomUUID(), name: "Ada" }
  const token = mentionToken(ada.id)
  const text = mentionText(`Hi ${token}!`, [ada])
  expect(text.display).toBe("Hi @Ada!")
  expect(text.edit("Hello @Ada!")).toBe(`Hello ${token}!`)
  expect(text.edit("Hi @Ada! Bye")).toBe(`Hi ${token}! Bye`)
  expect(text.edit("Hi @Ann!")).toBe("Hi @Ann!")
  expect(mentionText(token, []).display).toBe(token)
})
