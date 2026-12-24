import { expect, test } from "bun:test"
import { decrypt, encrypt, keyId, parseKeys } from "."

const [oldKey, newKey] = ["11".repeat(32), "22".repeat(32)]
const text = "Hej kören 👨‍👩‍👧‍👦"

test("text comes back unchanged, and equal texts are stored differently", () => {
  const keys = parseKeys(oldKey)
  const first = encrypt(text, "message:1", keys)
  expect(first).toStartWith(`v1.${keyId(keys[0] as Buffer)}.`)
  expect(first).not.toContain("Hej")
  expect(encrypt(text, "message:1", keys)).not.toBe(first)
  expect(decrypt(first, "message:1", keys)).toBe(text)
})

test("after a rotation the new key encrypts and older text stays readable", () => {
  const before = encrypt(text, "message:1", parseKeys(oldKey))
  const rotated = parseKeys(`${newKey},${oldKey}`)
  expect(decrypt(before, "message:1", rotated)).toBe(text)
  const after = encrypt(text, "message:2", rotated)
  expect(decrypt(after, "message:2", parseKeys(newKey))).toBe(text)
  expect(() => decrypt(before, "message:1", parseKeys(newKey))).toThrow("is not configured")
})

test("text that was moved to another record or changed is refused", () => {
  const keys = parseKeys(oldKey)
  const value = encrypt(text, "message:1", keys)
  expect(() => decrypt(value, "message:2", keys)).toThrow()
  const [version, id, data = ""] = value.split(".")
  const changed = `${version}.${id}.${data.startsWith("A") ? "B" : "A"}${data.slice(1)}`
  expect(() => decrypt(changed, "message:1", keys)).toThrow()
  expect(() => decrypt("Hej", "message:1", keys)).toThrow("not in the encrypted format")
})
