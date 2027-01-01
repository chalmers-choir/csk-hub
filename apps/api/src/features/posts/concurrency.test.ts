import { afterAll, beforeAll, expect, test } from "bun:test"
import { defineRelations, eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { createAuthorization } from "@/core/authz/authorization"
import * as authSchema from "@/core/db/schema/auth"
import { user } from "@/core/db/schema/auth"
import { group } from "@/core/db/schema/org-structure"
import { post, postTarget } from "@/core/db/schema/posts"
import { lockCurrentGroupAuthorizationFacts } from "@/features/org-structure"
import { describeWithDatabase } from "@test/database"
import { editPublishedPostCommand } from "./compose/commands"
import { getEditablePost, listOwnDrafts } from "./compose/reads"
import { listLatestPosts, listNewsFeed } from "./news-feed"
import { getPublishedPost } from "./published"
import { content, createPostsTestDatabase, to } from "./test-support"

const database = await createPostsTestDatabase()

const LOCK_NOT_AVAILABLE = "55P03"
const READ_ONLY_TRANSACTION = "25006"
const ACTIVE_TRANSACTION = "25001"

describeWithDatabase("Posts read and saved at the same time", database, (t) => {
  afterAll(() => t.drop())

  let author: string, singer: string, kk: string, mk: string

  beforeAll(async () => {
    kk = await t.choir("KK")
    mk = await t.choir("MK")
    author = await t.user()
    singer = await t.user()
    await t.join(author, kk)
    await t.join(singer, kk)
  })

  async function finishesInTime(work: Promise<unknown>) {
    const waited = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000))
    return Promise.race([work.then(() => true), waited])
  }

  test("a save locks the author's Groups and the ones it names, and no others", async () => {
    const unrelated = await t.gigGroup("Unrelated")
    const lock = (groupId: string) =>
      t.db.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update", { noWait: true }).execute()

    await t.db.transaction(async (tx) => {
      await lockCurrentGroupAuthorizationFacts(tx, { userId: author, selectedGroupIds: [mk] })
      for (const groupId of [kk, mk]) {
        await expect(lock(groupId)).rejects.toMatchObject({ cause: { code: LOCK_NOT_AVAILABLE } })
      }
      expect(await lock(unrelated)).toHaveLength(1)
    })
  })

  test("reading doesn't wait for a change to the reader's Memberships", async () => {
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:user:${author}`}))`)
      expect(await finishesInTime(listNewsFeed(t.access(author)))).toBe(true)
    })
  })

  test("reading doesn't wait for a save", async () => {
    const postId = await t.publish(author, { targets: [to(kk)] })
    const access = t.access(author)

    await t.db.transaction(async (tx) => {
      await tx.select({ id: post.id }).from(post).where(eq(post.id, postId)).for("update")
      const reads = Promise.all([
        listNewsFeed(access),
        listLatestPosts(access, 3),
        getPublishedPost(access, postId),
        getEditablePost(access, postId),
        listOwnDrafts(access)
      ])
      expect(await finishesInTime(reads)).toBe(true)
    })
  })

  test("a read can't write, or be part of a transaction that does", async () => {
    const postId = await t.publish(author, { targets: [to(kk)] })
    const { withAccess } = t.access(author)

    const write = withAccess(
      (_access, tx) => tx.update(post).set({ title: "Changed" }).where(eq(post.id, postId)).execute(),
      t.db,
      { readOnly: true }
    )
    await expect(write).rejects.toMatchObject({ cause: { code: READ_ONLY_TRANSACTION } })

    const nested = t.db.transaction((tx) => withAccess(async () => "read", tx, { readOnly: true }))
    await expect(nested).rejects.toMatchObject({ cause: { code: ACTIVE_TRANSACTION } })
  })

  test("a read sees one state throughout, though the audience changes meanwhile", async () => {
    const postId = await t.publish(author, { targets: [to(kk)] })

    const targets = await t.access(singer).withAccess(
      async (_access, tx) => {
        await tx.select({ id: post.id }).from(post).where(eq(post.id, postId))
        await t.db.delete(postTarget).where(eq(postTarget.postId, postId))
        return tx.select({ groupId: postTarget.groupId }).from(postTarget).where(eq(postTarget.postId, postId))
      },
      t.db,
      { readOnly: true }
    )

    expect(targets).toEqual([{ groupId: kk }])
    expect(await getPublishedPost(t.access(singer), postId)).toBeNull()
  })

  test("two saves at once don't deadlock over the connections their session checks need", async () => {
    const postId = await t.publish(author, { targets: [to(kk)] })
    const pool = new Pool({ connectionString: t.url, max: 2, connectionTimeoutMillis: 150 })
    const small = drizzle({
      client: pool,
      relations: { ...defineRelations(authSchema), ...authSchema.authRelations }
    })
    const { withCurrentRequest } = createAuthorization({
      database: small,
      readSession: async () => {
        await small.select({ id: user.id }).from(user).limit(1)
        return { user: { id: author } }
      }
    })
    const access = { database: small, withAccess: withCurrentRequest }

    try {
      const pages = await Promise.all([getEditablePost(access, postId), getEditablePost(access, postId)])
      expect(pages.map((page) => page?.id)).toEqual([postId, postId])

      const saves = await Promise.all(
        ["One", "Two"].map((title) =>
          editPublishedPostCommand(access, { postId, revision: 0, content: content({ targets: [to(kk)] }, title) })
        )
      )
      expect(saves.map(({ status }) => status).sort()).toEqual(["conflict", "success"])
    } finally {
      await pool.end()
    }
  })
})
