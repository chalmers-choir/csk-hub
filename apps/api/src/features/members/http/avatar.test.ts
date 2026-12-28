import { afterAll, expect, test } from "bun:test"
import { memoryStorage, storage } from "@chalmers-choir/storage"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq, isNotNull, isNull, sql } from "drizzle-orm"
import sharp from "sharp"
import { user } from "@/core/db/schema/auth"
import { storedFiles } from "@/core/db/schema/storage"
import { memberAvatar } from "@/core/db/schema/member-avatar"
import { createFileStorage } from "@/core/storage"
import { changeAvatar, normalizeAvatar } from "../avatar"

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
  if (real)
    test("scoped Garage credentials cannot read another bucket", async () => {
      await expect(storage({ ...process.env, S3_BUCKET: process.env.OTHER_S3_BUCKET }).ready()).rejects.toThrow()
    })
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
    const current = async () => (await t.db.select().from(user).where(eq(user.id, member.id)))[0].image
    expect((await hub.request(endpoint, { body: { image } })).status).toBe(401)
    expect((await hub.request(endpoint, { cookie, body: { image: "AAAA" } })).status).toBe(400)
    expect((await hub.request(endpoint, { cookie, body: { image, owner: viewer.member.id } })).status).toBe(400)
    expect((await hub.request(endpoint, { cookie, body: { image: "A".repeat(1048576) } })).status).toBe(413)
    expect((await upload()).status).toBe(204)
    const path = (await current()) as string
    expect((await hub.request(path)).status).toBe(401)
    const read = () => hub.request(path, { cookie: viewer.cookie })
    const response = await read()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("content-type")).toBe("image/webp")
    const meta = await sharp(await response.arrayBuffer()).metadata()
    expect(meta).toMatchObject({ width: 512, height: 512, format: "webp" })
    expect(meta.exif).toBeUndefined()
    const [attachment] = await t.db.select().from(memberAvatar).where(eq(memberAvatar.userId, member.id))
    // PostgreSQL prevents retirement while the current attachment references the live file.
    await expect(t.db.transaction((tx) => files.retire(tx, attachment.fileId))).rejects.toThrow()
    expect((await read()).status).toBe(200)
    await hub.setAccount(member.id, { banned: true })
    expect((await read()).status).toBe(404)
    await hub.setAccount(member.id, { banned: false })
    expect((await read()).status).toBe(200)
    const write = objects.write
    objects.write = async () => {
      throw new Error()
    }
    expect((await upload()).status).toBe(503)
    objects.write = write
    expect(await current()).toBe(path)
    expect((await upload()).status).toBe(204)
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
    await changeAvatar(t.db, files, member.id, bytes)
    const picture = async () => (await t.db.select().from(user).where(eq(user.id, member.id)))[0].image
    const old = await picture()
    const racing = {
      ...objects,
      write: async (name: string, data: Uint8Array, type: string) => {
        await objects.write(name, data, type)
        await hub.setAccount(member.id, { banned: true })
      }
    }
    await expect(changeAvatar(t.db, createFileStorage(t.db, racing), member.id, bytes)).rejects.toThrow()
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
    await Promise.all([changeAvatar(t.db, files, member.id, bytes), changeAvatar(t.db, files, member.id, null)])
    const active = await t.db.select().from(storedFiles).where(isNull(storedFiles.deleteAfter))
    const references = await t.db.select().from(memberAvatar).where(eq(memberAvatar.userId, member.id))
    expect(active).toHaveLength((await picture()) ? 1 : 0)
    expect(references.map((row) => row.fileId)).toEqual(active.map((row) => row.id))
    const admin = await hub.signedIn({ role: "admin" })
    await changeAvatar(t.db, files, member.id, bytes)
    await hub.setAccount(member.id, { banned: true })
    expect(
      (
        await hub.request(`/api/v1/users/${member.id}/erase`, {
          cookie: admin.cookie,
          body: { confirmation: `delete ${member.name}` }
        })
      ).status
    ).toBe(204)
    expect(await t.db.select().from(memberAvatar).where(eq(memberAvatar.userId, member.id))).toHaveLength(0)
    const orphaned = await t.db.select().from(storedFiles)
    expect(orphaned.length).toBeGreaterThan(0)
    expect(orphaned.every((row) => row.deleteAfter !== null)).toBe(true)
  })
  test("generic account updates cannot change a picture", async () => {
    const { cookie, member } = await hub.signedIn({ role: "admin" })
    for (const image of [null, "https://example.org/avatar"]) {
      expect(
        (await hub.request("/api/v1/users", { cookie, body: { name: "Invite", email: "invite@example.test", image } }))
          .status
      ).toBe(400)
      expect(
        (
          await hub.request("/api/v1/users/import", {
            cookie,
            body: { users: [{ name: "Invite", email: "invite@example.test", row: 1, image }] }
          })
        ).status
      ).toBe(400)
      for (const [route, body] of [
        ["update-user", { image }],
        ["admin/update-user", { userId: member.id, data: { image } }],
        ["admin/create-user", { email: "new@example.test", name: "Test", data: { image } }]
      ] as const) {
        expect((await hub.request(`/api/auth/${route}`, { cookie, body })).status).toBe(400)
      }
    }
    expect((await hub.request("/api/auth/update-user", { cookie, body: { name: "New name" } })).status).toBe(200)
  })
})

test("still images only, bounded before decoding", async () => {
  const input = sharp({ create: { width: 100, height: 200, channels: 3, background: "red" } })
  for (const format of ["png", "webp", "jpeg"] as const) {
    const data = await input.clone().toFormat(format).toBuffer()
    expect(await normalizeAvatar(data)).not.toBeNull()
  }
  expect(await normalizeAvatar(await input.clone().gif().toBuffer())).toBeNull()
  expect(await normalizeAvatar(Buffer.alloc(750001))).toBeNull()
  expect(
    await normalizeAvatar(
      await sharp({ create: { width: 8200, height: 2, channels: 3, background: "red" } })
        .png()
        .toBuffer()
    )
  ).toBeNull()
})
