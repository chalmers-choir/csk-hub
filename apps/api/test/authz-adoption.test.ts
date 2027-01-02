import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, expect, test } from "bun:test"
import { eq, sql } from "drizzle-orm"
import { AuthorizationDeniedError, createAuthorization } from "@/core/authz/authorization"
import type { Database } from "@/core/db"
import { session, user } from "@/core/db/schema/auth"
import { post } from "@/core/db/schema/posts"
import { createPost } from "@/features/posts/lifecycle"
import { getEditablePost, listOwnDrafts } from "@/features/posts/compose/reads"
import { listNewsFeed } from "@/features/posts/news-feed"
import { getPublishedPost } from "@/features/posts/published"
import { createTestDatabase, describeWithDatabase } from "./database"

const database = await createTestDatabase()

describeWithDatabase("adopted Post authorization", database, (t) => {
  afterAll(t.drop)

  async function actor(role = "user") {
    const userId = crypto.randomUUID()
    const sessionId = crypto.randomUUID()
    await t.db.insert(user).values({ id: userId, name: "Singer", email: `${userId}@example.test`, role })
    await t.db
      .insert(session)
      .values({ id: sessionId, token: crypto.randomUUID(), userId, expiresAt: new Date(Date.now() + 60000) })
    const access = createAuthorization({
      database: t.db,
      readSession: async () => {
        const [stored] = await t.db.select().from(session).where(eq(session.id, sessionId))
        return stored ? { user: { id: userId }, session: {} } : null
      }
    })
    return { userId, sessionId, access }
  }

  async function notice(authorId: string, publish: boolean) {
    return createPost(t.db, {
      authorId,
      publish,
      content: {
        originalLocale: "sv",
        translations: [],
        title: "Notice",
        body: { type: "doc", content: [{ type: "paragraph" }] },
        publisherGroupId: null,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: true,
        targets: []
      }
    })
  }

  test("read entrypoints derive Draft identity and enforce personal ownership", async () => {
    const owner = await actor()
    const other = await actor()
    const admin = await actor("admin")
    const draft = await notice(owner.userId, false)
    const published = await notice(owner.userId, true)
    const own = owner.access.withCurrentRequest
    const foreign = other.access.withCurrentRequest
    expect((await listOwnDrafts({ database: t.db, withAccess: own })).map((p) => p.id)).toEqual([draft.id])
    expect(await listOwnDrafts({ database: t.db, withAccess: foreign })).toEqual([])
    expect(await getEditablePost({ database: t.db, withAccess: own }, published.id)).toMatchObject({ id: published.id })
    expect(await getEditablePost({ database: t.db, withAccess: foreign }, published.id)).toBeNull()
    expect(await getEditablePost({ database: t.db, withAccess: admin.access.withCurrentRequest }, draft.id)).toBeNull()
    expect(await getPublishedPost({ database: t.db, withAccess: foreign }, draft.id)).toBeNull()
    await t.db.update(user).set({ banned: true }).where(eq(user.id, other.userId))
    await expect(listNewsFeed({ database: t.db, withAccess: foreign })).rejects.toBeInstanceOf(AuthorizationDeniedError)
  })

  test("feature-owned Post locks serialize with recall; subsequent reads reject deactivation and revocation", async () => {
    const owner = await actor()
    const published = await notice(owner.userId, true)
    async function blocked(write: (tx: Database) => Promise<unknown>) {
      await expect(
        t.db.transaction(async (other) => {
          await other.execute(sql`SET LOCAL lock_timeout = '100ms'`)
          return write(other)
        })
      ).rejects.toMatchObject({ cause: { code: "55P03" } })
    }
    await t.db.transaction(async (tx) => {
      const [resource] = await tx.select().from(post).where(eq(post.id, published.id)).for("update")
      await owner.access.requirePermission({ action: "post.update", context: { post: resource } }, tx)
      await blocked(async (other) =>
        other.update(post).set({ status: "Draft", publishedAt: null }).where(eq(post.id, published.id))
      )
    })
    await t.db.update(user).set({ banned: true }).where(eq(user.id, owner.userId))
    expect(
      await getEditablePost({ database: t.db, withAccess: owner.access.withCurrentRequest }, published.id)
    ).toBeNull()
    await t.db.update(user).set({ banned: false }).where(eq(user.id, owner.userId))
    await t.db.delete(session).where(eq(session.id, owner.sessionId))
    expect(
      await getEditablePost({ database: t.db, withAccess: owner.access.withCurrentRequest }, published.id)
    ).toBeNull()
  })
})
