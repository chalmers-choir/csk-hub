import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { insertMemberships } from "@test/memberships"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  type PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { Voice, VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq } from "drizzle-orm"
import { createAuthorization } from "@/core/authz/authorization"
import type { PostAddress, PostAudienceTarget } from "@/core/authz/model"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { choir, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { post, postContent } from "@/core/db/schema/posts"
import { createTestDatabase, type TestDatabase } from "@test/database"
import { createPostCommand } from "./compose/commands"
import type { PostContent } from "./lifecycle"

const organisationYear = currentOrganisationYear(stockholmToday())

export async function createPostsTestDatabase() {
  const database = await createTestDatabase()
  if (!database) return undefined
  return fixture(database)
}

function fixture(database: TestDatabase) {
  const { db } = database

  async function createGroup(values: typeof group.$inferInsert) {
    const [row] = await db.insert(group).values(values).returning({ id: group.id })
    if (!row) throw new Error("No Group created")
    return row.id
  }

  function access(userId: string) {
    const { withCurrentRequest } = createAuthorization({
      database: db,
      readSession: async () => ({ user: { id: userId } })
    })
    return { database: db, withAccess: withCurrentRequest }
  }

  return {
    ...database,

    /** What a Post read or command needs to act as this User. */
    access,

    async user({ role = "user" }: { role?: "user" | "admin" } = {}) {
      const id = crypto.randomUUID()
      await db.insert(user).values({ id, name: id, email: `${id}@example.test`, role })
      return id
    },

    /** Someone who has left CSK and kept their access. */
    async formerMember() {
      const userId = await this.user()
      await db.insert(associationMembership).values({ userId, status: "former", startDate: "2020-01-01" })
      return userId
    },

    async choir(name: string) {
      const id = await createGroup({ name, type: GroupType.Choir })
      await db.insert(choir).values({ groupId: id })
      return id
    },

    async section(choirId: string, voice: Voice) {
      const id = await createGroup({ type: GroupType.Section, choirId })
      await db.insert(section).values({ groupId: id, voice })
      return id
    },

    /** This year's Board. There is only one. */
    board: () => createGroup({ type: GroupType.Board, organisationYear }),
    webTeam: (year = organisationYear) => createGroup({ type: GroupType.WebTeam, organisationYear: year }),
    gigGroup: (name: string) => createGroup({ name, type: GroupType.GigGroup }),

    async join(userId: string, groupId: string, voice: VoiceDivision | null = null) {
      await insertMemberships(db, { userId, groupId, voice, startDate: "2020-01-01" })
    },

    /** Helps in an annual Group for this year. */
    async help(userId: string, groupId: string) {
      await insertMemberships(db, { userId, groupId, ...organisationYearPeriod(organisationYear) })
    },

    async appointToBoard(userId: string, boardId: string, positionCode: PositionCode) {
      const period = organisationYearPeriod(organisationYear)
      await db
        .insert(positionAppointment)
        .values({ userId, contextGroupId: boardId, positionCode, organisationYear, ...period })
    },

    async publish(authorId: string, address: Partial<PostAddress>) {
      const result = await createPostCommand(access(authorId), { content: content(address), publish: true })
      if (result.status !== "success") throw new Error(`Expected a published Post, got "${result.status}"`)
      return result.postId
    },

    async stored(postId: string) {
      const [row] = await db.select().from(post).where(eq(post.id, postId))
      if (!row) throw new Error("No such Post")
      const [variant] = await db
        .select()
        .from(postContent)
        .where(and(eq(postContent.postId, postId), eq(postContent.locale, row.originalLocale)))
      return { ...row, title: variant?.title, body: variant?.body }
    }
  }
}

/** A personal Post without an audience, unless the address says otherwise. */
export function content(address: Partial<PostAddress> = {}, title = "Notice"): PostContent {
  return {
    title,
    originalLocale: "sv",
    translations: [],
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Notice" }] }] },
    publisherGroupId: null,
    audienceAll: false,
    audienceMembership: EVERY_STATUS,
    visibility: NOBODY_ELSE,
    targets: [],
    ...address
  }
}

export function to(groupId: string): PostAudienceTarget {
  return { groupId }
}
