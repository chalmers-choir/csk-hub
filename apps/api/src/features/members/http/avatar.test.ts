import { afterAll, expect, test } from "bun:test"
import { createServiceVerifier } from "@chalmers-choir/api"
import { MAX_AVATAR_BASE64_LENGTH, MAX_AVATAR_BYTES } from "@csk-hub/shared/shared/avatar-image"
import { memoryStorage, storage } from "@chalmers-choir/storage"
import {
  getConversation,
  getCurrentCapabilities,
  getMemberProfile,
  listMembers,
  startConversation
} from "@csk-hub/api-client"
import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { createApiHarness, testOrigin } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq, isNotNull, isNull, sql } from "drizzle-orm"
import sharp from "sharp"
import { user } from "@/core/db/schema/auth"
import { storedFiles } from "@/core/db/schema/storage"
import { createFileStorage } from "@/core/storage"
import { changeAvatar, memberAvatarReadScope, normalizeAvatar } from "../avatar"

const database = await createTestDatabase()
afterAll(() => database?.drop())
describeWithDatabase("Profile pictures", database, (t) => {
  const real = process.env.TEST_GARAGE === "1"
  if (
    real &&
    (!process.env.S3_BUCKET?.startsWith("fixture-") || !process.env.S3_ENDPOINT?.startsWith("http://127.0.0.1:"))
  )
    throw new Error("Expected disposable Garage")
  const objects = real ? storage(process.env) : memoryStorage()
  const files = createFileStorage(t.db, objects)
  const hub = createApiHarness(t, { override: (host) => ({ ...host, storage: files }) })
  test("publish, read, replace, revoke and reclaim", async () => {
    const { member, cookie } = await hub.signedIn()
    const viewer = await hub.signedIn()
    const image = (
      await sharp({ create: { width: 700, height: 800, channels: 3, background: "red" } })
        .png()
        .withMetadata()
        .toBuffer()
    ).toString("base64")
    const endpoint = "/api/v1/me/avatar"
    const upload = () => hub.request(endpoint, { cookie, body: { image } })
    const current = async () =>
      avatarFileId((await t.db.select().from(user).where(eq(user.id, member.id)))[0]?.image, member.id, testOrigin)
    expect((await hub.request(endpoint, { body: { image } })).status).toBe(401)
    expect((await hub.request(endpoint, { cookie, body: { image: "AAAA" } })).status).toBe(400)
    expect((await hub.request(endpoint, { cookie, body: { image, owner: viewer.member.id } })).status).toBe(400)
    expect(
      (await hub.request(endpoint, { cookie, body: { image: "A".repeat(MAX_AVATAR_BASE64_LENGTH + 1024) } })).status
    ).toBe(413)
    expect((await upload()).status).toBe(204)
    const fileId = (await current()) as string
    const path = `/api/v1/members/${member.id}/avatar/${fileId}`
    expect((await hub.request(path)).status).toBe(401)
    const read = () => hub.request(path, { cookie: viewer.cookie })
    const response = await read()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, max-age=60")
    expect(response.headers.get("content-type")).toBe("image/webp")
    const meta = await sharp(await response.arrayBuffer()).metadata()
    expect(meta).toMatchObject({ width: 512, height: 512, format: "webp" })
    expect(meta.exif).toBeUndefined()

    const small = await hub.request(`${path}?size=small`, { cookie: viewer.cookie })
    expect(await sharp(await small.arrayBuffer()).metadata()).toMatchObject({ width: 168, height: 168, format: "webp" })

    // A picture the browser has is confirmed without reading the file, but only while it may be seen.
    const known = { "If-None-Match": response.headers.get("etag") ?? "" }
    const confirm = (url = path) => hub.request(url, { cookie: viewer.cookie, headers: known })
    const readFile = objects.read
    objects.read = async () => {
      throw new Error("The file was read")
    }
    const confirmed = await confirm()
    expect(confirmed.status).toBe(304)
    expect(confirmed.headers.get("cache-control")).toBe("private, max-age=60")
    expect(confirmed.headers.get("vary")).toContain("Cookie")
    expect((await hub.request(path, { headers: known })).status).toBe(401)
    objects.read = readFile
    // The full picture doesn't stand in for the small one.
    expect((await confirm(`${path}?size=small`)).status).toBe(200)
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.liveId, fileId))).toHaveLength(1)
    await hub.setAccount(member.id, { banned: true })
    expect((await read()).status).toBe(404)
    expect((await confirm()).status).toBe(404)
    await hub.setAccount(member.id, { banned: false })
    expect((await read()).status).toBe(200)
    const write = objects.write
    objects.write = async () => {
      throw new Error()
    }
    expect((await upload()).status).toBe(503)
    objects.write = write
    expect(await current()).toBe(fileId)
    expect((await upload()).status).toBe(204)
    const replacement = await current()
    expect(replacement).not.toBeNull()
    expect(replacement).not.toBe(fileId)
    expect((await read()).status).toBe(404)
    expect((await hub.request(endpoint, { cookie, method: "DELETE" })).status).toBe(204)
    expect(await current()).toBeNull()
    await t.db
      .update(storedFiles)
      .set({ deleteAfter: new Date(0) })
      .where(isNotNull(storedFiles.deleteAfter))
    await files.cleanup()
    expect(await t.db.select().from(storedFiles)).toHaveLength(0)
  })
  test("a database rollback after verified PUT preserves the reference, and cleanup retries", async () => {
    const { member } = await hub.signedIn()
    const bytes = await sharp({ create: { width: 512, height: 512, channels: 3, background: "blue" } })
      .webp()
      .toBuffer()
    await changeAvatar(t.db, files, testOrigin, member.id, bytes)
    const picture = async () =>
      avatarFileId((await t.db.select().from(user).where(eq(user.id, member.id)))[0]?.image, member.id, testOrigin)
    const old = await picture()
    const racing = {
      ...objects,
      write: async (name: string, data: Uint8Array, type: string) => {
        await objects.write(name, data, type)
        await hub.setAccount(member.id, { banned: true })
      }
    }
    await expect(changeAvatar(t.db, createFileStorage(t.db, racing), testOrigin, member.id, bytes)).rejects.toThrow()
    expect(await picture()).toBe(old)
    await t.db
      .update(storedFiles)
      .set({ deleteAfter: new Date(0) })
      .where(isNotNull(storedFiles.deleteAfter))
    const flaky = createFileStorage(t.db, {
      ...objects,
      delete: async () => {
        throw new Error("offline")
      }
    })
    expect(await flaky.cleanup()).toEqual({ deleted: 0, failed: 1 })
    expect(await files.cleanup()).toEqual({ deleted: 0, failed: 0 })
    await t.db
      .update(storedFiles)
      .set({ retryAfter: sql`now()` })
      .where(isNotNull(storedFiles.retryAfter))
    expect(await files.cleanup()).toEqual({ deleted: 1, failed: 0 })
    expect(await t.db.select().from(storedFiles)).toHaveLength(1)
    await hub.setAccount(member.id, { banned: false })
    await Promise.all([
      changeAvatar(t.db, files, testOrigin, member.id, bytes),
      changeAvatar(t.db, files, testOrigin, member.id, null)
    ])
    const active = await t.db.select().from(storedFiles).where(isNull(storedFiles.deleteAfter))
    const reference = await picture()
    expect(active).toHaveLength(reference ? 1 : 0)
    expect(active.map((row) => row.id)).toEqual(reference ? [reference] : [])
    const admin = await hub.signedIn({ role: "admin" })
    await changeAvatar(t.db, files, testOrigin, member.id, bytes)
    await hub.setAccount(member.id, { banned: true })
    expect(
      (
        await hub.request(`/api/v1/users/${member.id}/erase`, {
          cookie: admin.cookie,
          body: { confirmation: `delete ${member.name}` }
        })
      ).status
    ).toBe(204)
    expect(await t.db.select().from(user).where(eq(user.id, member.id))).toHaveLength(0)
    const orphaned = await t.db.select().from(storedFiles)
    expect(orphaned.length).toBeGreaterThan(0)
    expect(orphaned.every((row) => row.deleteAfter !== null)).toBe(true)
  })
  test("member projections use the canonical user.image URL, not a historical external image", async () => {
    const { member, cookie } = await hub.signedIn({ name: "Avatar owner" })
    const viewer = await hub.signedIn()
    const ownerClient = hub.client(cookie)
    const viewerClient = hub.client(viewer.cookie)
    const started = await startConversation({
      client: viewerClient,
      body: { memberIds: [member.id], text: "Hej!", idempotencyKey: crypto.randomUUID() }
    })
    expect(started.response?.status).toBe(200)
    const conversationId = started.data?.conversationId ?? ""

    async function expectProjectedImage(path: string | null) {
      const profile = await getMemberProfile({ client: viewerClient, path: { memberId: member.id } })
      expect(profile.data?.profile.image).toBe(path)
      const directory = await listMembers({ client: viewerClient, query: { query: member.name } })
      expect(directory.data?.items.find((item) => item.id === member.id)?.image).toBe(path)
      expect((await getCurrentCapabilities({ client: ownerClient })).data?.user.image).toBe(path)
      expect((await getConversation({ client: viewerClient, path: { conversationId } })).data?.otherMemberImage).toBe(
        path
      )
    }

    // An old external URL is never rendered or interpreted as a managed file.
    const authImage = "https://example.org/legacy.png"
    await t.db.update(user).set({ image: authImage }).where(eq(user.id, member.id))
    await expectProjectedImage(null)
    const image = (
      await sharp({ create: { width: 30, height: 30, channels: 3, background: "red" } })
        .png()
        .toBuffer()
    ).toString("base64")
    const endpoint = "/api/v1/me/avatar"
    expect((await hub.request(endpoint, { cookie, body: { image } })).status).toBe(204)
    const [updated] = await t.db.select().from(user).where(eq(user.id, member.id))
    const fileId = avatarFileId(updated.image, member.id, testOrigin)
    expect(fileId).toBeString()
    await expectProjectedImage(`${testOrigin}/api/v1/members/${member.id}/avatar/${fileId}`)
    await hub.setAccount(member.id, { banned: true })
    expect(
      (await getConversation({ client: viewerClient, path: { conversationId } })).data?.otherMemberImage
    ).toBeNull()
    await hub.setAccount(member.id, { banned: false })
    expect((await hub.request(endpoint, { cookie, method: "DELETE" })).status).toBe(204)
    await expectProjectedImage(null)
    expect((await t.db.select().from(user).where(eq(user.id, member.id)))[0].image).toBeNull()
  })
  test("a dangling or another member's URL never prevents removal or retires their file", async () => {
    const first = await hub.signedIn()
    const second = await hub.signedIn()
    const bytes = await sharp({ create: { width: 512, height: 512, channels: 3, background: "gray" } })
      .webp()
      .toBuffer()
    await changeAvatar(t.db, files, testOrigin, second.member.id, bytes)
    const [other] = await t.db.select().from(user).where(eq(user.id, second.member.id))
    const fileId = avatarFileId(other.image, second.member.id, testOrigin) ?? ""
    await t.db.update(user).set({ image: other.image }).where(eq(user.id, first.member.id))
    expect(
      (await hub.request(`/api/v1/members/${first.member.id}/avatar/${fileId}`, { cookie: first.cookie })).status
    ).toBe(404)
    expect((await hub.request("/api/v1/me/avatar", { cookie: first.cookie, method: "DELETE" })).status).toBe(204)
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.liveId, fileId))).toHaveLength(1)
    // Without the FK, an administrative retirement can leave a stale URL. Hub recovers on replacement.
    await t.db.transaction((tx) => files.retire(tx, fileId))
    expect((await hub.request(new URL(other.image ?? "").pathname, { cookie: second.cookie })).status).toBe(404)
    await changeAvatar(t.db, files, testOrigin, second.member.id, bytes)
    const [replaced] = await t.db.select().from(user).where(eq(user.id, second.member.id))
    expect(avatarFileId(replaced.image, second.member.id, testOrigin)).not.toBe(fileId)
    await changeAvatar(t.db, files, testOrigin, second.member.id, null)
  })
  test("user invitations cannot specify a picture", async () => {
    const { cookie } = await hub.signedIn({ role: "admin" })
    for (const image of [null, "https://example.org/avatar"]) {
      const invite = { name: "Invite", email: "invite@example.test", image }
      expect((await hub.request("/api/v1/users", { cookie, body: invite })).status).toBe(400)
      expect(
        (await hub.request("/api/v1/users/import", { cookie, body: { users: [{ ...invite, row: 1 }] } })).status
      ).toBe(400)
    }
  })
  test("accepts even a high-entropy lossless crop without an intermediate JPEG", async () => {
    const { cookie } = await hub.signedIn()
    const raw = Buffer.alloc(512 * 512 * 4)
    crypto.getRandomValues(raw.subarray(0, 65536))
    for (let offset = 65536; offset < raw.length; offset += 65536) {
      crypto.getRandomValues(raw.subarray(offset, offset + 65536))
    }
    const image = (
      await sharp(raw, { raw: { width: 512, height: 512, channels: 4 } })
        .png()
        .toBuffer()
    ).toString("base64")
    expect(image.length).toBeGreaterThan(1048576)
    expect((await hub.request("/api/v1/me/avatar", { cookie, body: { image } })).status).toBe(204)
    expect((await hub.request("/api/v1/me/avatar", { cookie, method: "DELETE" })).status).toBe(204)
  })

  test("a service can read any active member's current avatar only with the exact Hub API scope", async () => {
    const origin = "https://avatar-hub.example.test"
    const issuer = `${origin}/api/auth`
    const wrongScope = "api:csk-hub.diagnostics.read"
    const serviceHub: ReturnType<typeof createApiHarness> = createApiHarness(t, {
      origin,
      override: (host) => ({
        ...host,
        storage: files,
        verifyService: (scope, authorization) =>
          createServiceVerifier(
            { issuer, resource: origin, scope },
            { fetch: async (url, init) => serviceHub.api.request(url, init) }
          )(authorization)
      })
    })
    const { cookie: adminCookie } = await serviceHub.signedIn({ role: "admin" })
    const save = (body: Record<string, unknown>) =>
      serviceHub.request("/api/v1/oidc-clients", { cookie: adminCookie, body })
    const otherOrigin = "https://other-avatar-api.example.test"
    for (const [identifier, scopes] of [
      [origin, [memberAvatarReadScope, wrongScope]],
      [otherOrigin, ["api:other-avatar.read"]]
    ] as const) {
      expect((await save({ action: "registerResource", identifier, name: identifier, scopes })).status).toBe(200)
    }
    const created = await save({
      action: "create",
      name: "Avatar consumer",
      signIn: false,
      scopes: [],
      claimGroups: [],
      redirectUrls: [],
      clientCredentialsScopes: [memberAvatarReadScope, wrongScope, "api:other-avatar.read"]
    })
    expect(created.status).toBe(200)
    const { credentials } = await created.json()
    async function bearer(scope: string, resource = origin) {
      const response = await serviceHub.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({ grant_type: "client_credentials", scope, resource }),
        origin: null,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")}`
        }
      })
      expect(response.status).toBe(200)
      return `Bearer ${(await response.json()).access_token}`
    }
    const [valid, noScope, wrongAudience] = await Promise.all([
      bearer(memberAvatarReadScope),
      bearer(wrongScope),
      bearer("api:other-avatar.read", otherOrigin)
    ])
    const { member, cookie } = await serviceHub.signedIn()
    const other = await serviceHub.signedIn()
    const bytes = await sharp({ create: { width: 512, height: 512, channels: 3, background: "blue" } })
      .webp()
      .toBuffer()
    await changeAvatar(t.db, files, origin, member.id, bytes)
    await changeAvatar(t.db, files, origin, other.member.id, bytes)
    const path = `/api/v1/members/${member.id}/avatar`
    const read = (authorization: string, target = path) =>
      serviceHub.request(target, { origin: null, headers: { authorization } })
    expect((await serviceHub.request(path, { cookie })).status).toBe(401)
    expect((await serviceHub.request(path)).status).toBe(401)
    expect((await read(noScope)).status).toBe(403)
    expect((await read(wrongAudience)).status).toBe(401)
    const result = await read(valid)
    expect(result.status).toBe(200)
    expect(result.headers.get("cache-control")).toBe("private, no-store")
    expect(Buffer.from(await result.arrayBuffer())).toEqual(bytes)
    expect((await read(valid, `/api/v1/members/${other.member.id}/avatar`)).status).toBe(200)
    expect((await read(valid, "/api/v1/members/nonexistent/avatar")).status).toBe(404)
    expect(
      (await serviceHub.request("/api/v1/me/avatar", { method: "DELETE", headers: { authorization: valid } })).status
    ).toBe(401)
    await serviceHub.setAccount(member.id, { banned: true })
    expect((await read(valid)).status).toBe(404)
    await serviceHub.setAccount(member.id, { banned: false })
    await changeAvatar(t.db, files, origin, member.id, null)
    expect((await read(valid)).status).toBe(404)
    await changeAvatar(t.db, files, origin, other.member.id, null)
  })
})

test("still images only, bounded before decoding", async () => {
  const input = sharp({ create: { width: 100, height: 200, channels: 3, background: "red" } })
  for (const format of ["png", "webp", "jpeg"] as const) {
    const data = await input.clone().toFormat(format).toBuffer()
    expect(await normalizeAvatar(data)).not.toBeNull()
  }
  expect(await normalizeAvatar(await input.clone().gif().toBuffer())).toBeNull()
  expect(await normalizeAvatar(Buffer.alloc(MAX_AVATAR_BYTES + 1))).toBeNull()
  expect(
    await normalizeAvatar(
      await sharp({ create: { width: 8200, height: 2, channels: 3, background: "red" } })
        .png()
        .toBuffer()
    )
  ).toBeNull()
})
