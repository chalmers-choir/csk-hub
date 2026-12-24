import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { getEnv } from "@/core/config/env"

const ALGORITHM = "aes-256-gcm"
const VERSION = "v1"
const NONCE_BYTES = 12
const TAG_BYTES = 16

/** The setting's keys, newest first. The first one encrypts, and all of them decrypt. */
export function parseKeys(setting: string) {
  return setting.split(",").map((hex) => Buffer.from(hex, "hex"))
}

/** Derived from the key, so a replaced key can never be mistaken for the one that encrypted a value. */
export function keyId(key: Buffer) {
  return createHash("sha256").update(key).digest("hex").slice(0, 8)
}

/**
 * Encrypts text for the database as `v1.<key ID>.<data>`. `boundTo` names the record the text belongs to:
 * decrypting it as another record's text fails.
 */
export function encrypt(text: string, boundTo: string, keys = parseKeys(getEnv().MESSAGE_ENCRYPTION_KEYS)) {
  const [key] = keys
  if (!key) throw new Error("No encryption key is configured.")
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES }).setAAD(Buffer.from(boundTo))
  const data = Buffer.concat([nonce, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()])
  return `${VERSION}.${keyId(key)}.${data.toString("base64url")}`
}

export function decrypt(value: string, boundTo: string, keys = parseKeys(getEnv().MESSAGE_ENCRYPTION_KEYS)) {
  const [version, id, encoded] = value.split(".")
  if (version !== VERSION || !id || !encoded) throw new Error("The value is not in the encrypted format.")
  const key = keys.find((candidate) => keyId(candidate) === id)
  if (!key) throw new Error(`Encryption key ${id} is not configured.`)
  const data = Buffer.from(encoded, "base64url")
  const decipher = createDecipheriv(ALGORITHM, key, data.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES })
    .setAAD(Buffer.from(boundTo))
    .setAuthTag(data.subarray(-TAG_BYTES))
  return decipher.update(data.subarray(NONCE_BYTES, -TAG_BYTES), undefined, "utf8") + decipher.final("utf8")
}
