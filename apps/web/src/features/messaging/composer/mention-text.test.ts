import { expect, test } from "bun:test"
import { mentionText } from "./mention-text"

test("editing around a mention preserves its identity, editing its name removes it", () => {
  const text = mentionText("Hi @[a]!", [{ id: "a", name: "Ada" }])
  expect(text.display).toBe("Hi @Ada!")
  expect(text.edit("Hello @Ada!")).toBe("Hello @[a]!")
  expect(text.edit("Hi @Ada! Bye")).toBe("Hi @[a]! Bye")
  expect(text.edit("Hi @Ann!")).toBe("Hi @Ann!")
  expect(mentionText("@[b]", [{ id: "a", name: "Ada" }]).display).toBe("@[b]")
})
