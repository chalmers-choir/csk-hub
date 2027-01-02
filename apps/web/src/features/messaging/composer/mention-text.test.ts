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

test("a selected page displays its short title while preserving the actual URL", () => {
  const id = crypto.randomUUID()
  const origin = "https://hub.example"
  const url = `${origin}/events/${id}`
  const title = "A concert"
  const text = mentionText(`See ${url}!`, [], new Map([[`events:${id}`, title]]), origin)
  expect(text.display).toBe("See A concert!")
  expect(text.edit("See A concert! Tomorrow")).toBe(`See ${url}! Tomorrow`)
  expect(text.edit("See A new concert!")).toBe("See A new concert!")
})
