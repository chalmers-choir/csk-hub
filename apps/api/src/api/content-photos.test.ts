import { ACTIVE_ONLY, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, expect, test } from "bun:test"
import { memoryStorage } from "@chalmers-choir/storage"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq, sql } from "drizzle-orm"
import sharp from "sharp"
import { contentPhoto } from "@/core/db/schema/content-photos"
import { storedFiles } from "@/core/db/schema/storage"
import { createFileStorage } from "@/core/storage"
import { normalizePhoto } from "./content-photos"

const database = await createTestDatabase()
afterAll(() => database?.drop())
const image = await sharp({ create: { width: 2600, height: 1300, channels: 3, background: "blue" } })
  .png()
  .withMetadata()
  .toBuffer()

test("compresses without cropping and strips metadata", async () => {
  const result = await normalizePhoto(image)
  if (!result) throw new Error("Expected normalized photo")
  expect(await sharp(result).metadata()).toMatchObject({ width: 2048, height: 1024, format: "webp" })
  expect((await sharp(result).metadata()).exif).toBeUndefined()
  expect(await normalizePhoto(Buffer.from("not an image"))).toBeNull()
})

describeWithDatabase("Inline private photos", database, (t) => {
  const objects = memoryStorage()
  const files = createFileStorage(t.db, objects)
  const h = createApiHarness(t, { override: (host) => ({ ...host, storage: files }) })
  const photoPath = "/api/v1/content-photos"
  const plain = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "News" }] }] }

  function doc(fileId: string) {
    return { type: "doc", content: [{ type: "photo", attrs: { fileId, alt: "Choir" } }] }
  }
  async function upload(cookie: string) {
    const response = await h.request(photoPath, { cookie, body: { image: image.toString("base64") } })
    expect(response.status).toBe(201)
    return ((await response.json()) as { fileId: string }).fileId
  }
  const postFields = {
    title: "Photograph",
    publisherGroupId: null,
    audienceAll: true,
    audienceMembership: ACTIVE_ONLY,
    visibility: NOBODY_ELSE,
    targets: []
  }
  test("pending uploader alone may read/attach; post audience can read after publish; removal retires", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const other = await h.signedIn({ role: "admin" })
    const member = await h.signedIn()
    const fileId = await upload(admin.cookie)
    const url = `${photoPath}/${fileId}`
    expect((await h.request(url, { cookie: admin.cookie })).status).toBe(200)
    expect((await h.request(url, { cookie: other.cookie })).status).toBe(404)
    expect((await h.request(url)).status).toBe(401)
    const stolen = await h.request("/api/v1/posts", {
      cookie: other.cookie,
      body: { ...postFields, body: doc(fileId), publish: true }
    })
    expect(stolen.status).toBe(400)
    const draft = await h.request("/api/v1/posts", {
      cookie: admin.cookie,
      body: { ...postFields, body: doc(fileId), publish: false }
    })
    expect(draft.status).toBe(201)
    const { id, revision } = (await draft.json()) as { id: string; revision: number }
    expect((await h.request(url, { cookie: member.cookie })).status).toBe(404)
    const published = await h.request(`/api/v1/posts/${id}/draft`, {
      cookie: admin.cookie,
      method: "PUT",
      body: { ...postFields, body: doc(fileId), publish: true, revision }
    })
    expect(published.status).toBe(200)
    const current = (await published.json()) as { revision: number }
    const response = await h.request(url, { cookie: member.cookie })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, max-age=60")
    expect(response.headers.get("vary")).toContain("Cookie")
    const etag = response.headers.get("etag") ?? ""
    const known = { "If-None-Match": etag }
    expect((await h.request(url, { cookie: member.cookie, headers: known })).status).toBe(304)
    expect((await h.request(url, { headers: known })).status).toBe(401)
    const small = await h.request(`${url}?size=small`, { cookie: member.cookie, headers: known })
    expect(small.status).toBe(200)
    expect(small.headers.get("etag")).not.toBe(etag)
    expect(await sharp(await small.arrayBuffer()).metadata()).toMatchObject({ width: 1024, height: 512 })
    const edit = await h.request(`/api/v1/posts/${id}/published`, {
      cookie: admin.cookie,
      method: "PUT",
      body: { ...postFields, body: plain, revision: current.revision }
    })
    expect(edit.status).toBe(200)
    expect((await h.request(url, { cookie: member.cookie })).status).toBe(404)
    expect((await h.request(url, { cookie: member.cookie, headers: known })).status).toBe(404)
    expect((await t.db.select().from(storedFiles).where(eq(storedFiles.id, fileId)))[0]?.liveId).toBeNull()
  })
  test("event draft, publication and deletion use the same photo lifecycle; expired uploads are retired", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const member = await h.signedIn()
    const fileId = await upload(admin.cookie)
    const startsAt = "2027-04-01T18:00"
    const created = await h.request("/api/v1/events", {
      cookie: admin.cookie,
      body: {
        type: "Meeting",
        title: "Photo event",
        description: doc(fileId),
        schedule: { allDay: false, startsAt, endsAt: "2027-04-01T20:00" },
        participationMode: "None",
        rehearsal: {},
        gig: {},
        social: {},
        audienceAll: true,
        audienceMembership: ACTIVE_ONLY,
        visibility: NOBODY_ELSE,
        targets: [],
        details: []
      }
    })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    expect((await h.request(`${photoPath}/${fileId}`, { cookie: member.cookie })).status).toBe(404)
    expect(
      (await h.request(`/api/v1/events/${id}/status`, { cookie: admin.cookie, body: { status: "Published" } })).status
    ).toBe(204)
    expect((await h.request(`${photoPath}/${fileId}`, { cookie: member.cookie })).status).toBe(200)
    expect((await h.request(`/api/v1/events/${id}`, { cookie: admin.cookie, method: "DELETE" })).status).toBe(204)
    expect((await h.request(`${photoPath}/${fileId}`, { cookie: member.cookie })).status).toBe(404)
    const abandoned = await upload(admin.cookie)
    await t.db
      .update(contentPhoto)
      .set({ expiresAt: sql`now() - interval '1 day'` })
      .where(eq(contentPhoto.fileId, abandoned))
    await files.cleanup()
    expect((await t.db.select().from(storedFiles).where(eq(storedFiles.id, abandoned)))[0]?.liveId).toBeNull()
    expect((await t.db.select().from(storedFiles).where(eq(storedFiles.id, fileId)))[0]?.liveId).toBeNull()
  })
})
