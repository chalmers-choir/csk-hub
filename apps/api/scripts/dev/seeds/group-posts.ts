import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { EVERY_STATUS, type MembershipSelection, type Visibility } from "@csk-hub/shared/shared/visibility"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import type { JSONContent } from "@tiptap/core"
import { and, eq, lt } from "drizzle-orm"
import { activeOn } from "@/core/db/periods"
import { group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { post, postContent, postRead, postTarget } from "@/core/db/schema/posts"
import { accountId, DEMO_ACCOUNTS } from "./accounts"
import { CURRENT_MEMBERS, FORMER_MEMBERS, type SeedDatabase, seedId } from "./data"
import { publishedDaysAgo } from "./posts"
import { demoEventLink, demoMention, linkNode, paragraph, textNode } from "./references"

const READ_AFTER_DAYS = 7

type Groups = Awaited<ReturnType<typeof listGroups>>

type Fixture = {
  title: string
  paragraphs: string[]
  daysAgo: number
  pinned?: boolean
  state?: "draft" | "recalled" | "edited"
  /** Whoever holds the Position; an Admin when it is vacant. */
  author:
    | { account: Parameters<typeof accountId>[0] }
    | { position: PositionCode; in: string | undefined }
    | { member: string }
  publisher?: string
  /** Everyone in CSK when left out. */
  targets?: { groupId?: string; voiceCapability?: VoiceDivision }[]
  /** Active and Passive members when left out. */
  audienceMembership?: MembershipSelection
  visibility?: Visibility
}

const STATUS_OF = {
  draft: "Draft",
  published: "Published",
  edited: "Published",
  recalled: "Recalled"
} as const

/** Posts that not everyone sees, and one in each state. Every author may publish and address them that way. */
function fixtures({ annual, choir, sectionOf }: Groups): Fixture[] {
  const board = annual(GroupType.Board)
  const social = annual(GroupType.SocialCommittee)
  const concerts = annual(GroupType.ConcertCommittee)
  const web = annual(GroupType.WebTeam)
  return [
    ...(["MK", "DK", "KK"] as const).map((name, index) => ({
      title: `${name}: programmet för nästa konsert`,
      paragraphs: [
        `Nu är programmet för ${name}:s nästa konsert klart. Vi börjar med de nya styckena på nästa repetition.`,
        "Säg till Notfiskalen om du saknar noter."
      ],
      daysAgo: 3 + index,
      pinned: true,
      author: { position: PositionCode.Conductor, in: choir(name) },
      targets: [{ groupId: choir(name) }]
    })),
    {
      title: "MKT1: stämfika före stämrepet",
      paragraphs: ["Vi ses en halvtimme tidigare och fikar tillsammans. Jag tar med bullar."],
      daysAgo: 1,
      author: { position: PositionCode.SectionParent, in: sectionOf("MK", "T1") },
      targets: [{ groupId: sectionOf("MK", "T1") }]
    },
    {
      title: "Alla basar: vi behöver fler till giget",
      paragraphs: ["Vi är för få basar till nästa gig. Hör av dig om du kan, vilken kör du än sjunger i."],
      daysAgo: 4,
      author: { position: PositionCode.OrganisationGigCoordinator, in: board },
      targets: [{ voiceCapability: "B1" }, { voiceCapability: "B2" }],
      visibility: { csk: true, choirs: [], ...CURRENT_MEMBERS }
    },
    {
      title: "Styret har haft möte",
      paragraphs: [
        "Styret har gått igenom budgeten och planerat nästa körmöte.",
        "Rättelse: körmötet börjar 18.30, inte 18.00."
      ],
      daysAgo: 6,
      pinned: true,
      state: "edited",
      author: { position: PositionCode.Secretary, in: board },
      publisher: board
    },
    {
      title: "Jubileumskonsert: gamla körvänner är också välkomna",
      paragraphs: [
        "Till våren sjunger vi tillsammans med dem som har varit med förr. Noterna delas ut på första repetitionen.",
        "Har du slutat i kören? Hör av dig till styret om du vill vara med."
      ],
      daysAgo: 7,
      author: { position: PositionCode.Chair, in: board },
      publisher: board,
      audienceMembership: EVERY_STATUS
    },
    {
      title: "Säljer min gamla körpärm",
      paragraphs: ["Jag har slutat i kören men har kvar en pärm i fint skick. Skriv till mig om du vill ha den."],
      daysAgo: 9,
      author: { member: FORMER_MEMBERS[1].id },
      audienceMembership: EVERY_STATUS
    },
    {
      title: "Sexmästeriet: vem gör vad på sittningen?",
      paragraphs: ["Vi behöver två till i köket och en som håller i sångerna. Skriv vad du helst vill göra."],
      daysAgo: 2,
      author: { position: PositionCode.DeputySocialCoordinator, in: social },
      publisher: social,
      targets: [{ groupId: social }]
    },
    {
      title: "Konsertmästeriet: genrep och publikinsläpp",
      paragraphs: ["Vi delar upp insläpp, garderob och scen mellan oss. Kom en timme före genrepet."],
      daysAgo: 5,
      author: { account: "konsertmastare" },
      targets: [{ groupId: concerts }]
    },
    {
      title: "Webmästeriet: nya bilder till webbplatsen",
      paragraphs: ["Vi behöver byta bilderna på startsidan. Lägg gärna in förslag före nästa möte."],
      daysAgo: 3,
      author: { account: "admin" },
      publisher: web,
      targets: [{ groupId: web }]
    },
    {
      title: "Konserten flyttas till en större lokal",
      paragraphs: ["Vi väntar på besked om lokalen och publicerar det här igen när den är bokad."],
      daysAgo: 8,
      state: "recalled",
      author: { account: "konsertmastare" },
      publisher: board
    },
    ...(["admin", "konsertmastare", "medlem"] as const).map((account) => ({
      title: "Tips inför repetitionshelgen",
      paragraphs: ["Ta med en extra tröja, det är kallt i lokalen.", "Mer att fylla på med här."],
      daysAgo: 1,
      state: "draft" as const,
      author: { account }
    }))
  ]
}

/** Reruns preserve edits. */
export async function seedGroupPosts(database: SeedDatabase) {
  let created = 0
  for (const fixture of fixtures(await listGroups(database))) {
    const { title, state, publisher, targets = [], audienceMembership = CURRENT_MEMBERS } = fixture
    const authorId = await authorOf(database, fixture.author)
    const writtenAt = publishedDaysAgo(fixture.daysAgo)
    const publishedAt = state === "draft" || state === "recalled" ? null : writtenAt
    // Drafts share a title, one for each author.
    const id = seedId(`group-post:${title}${state === "draft" ? `:${authorId}` : ""}`)
    const editedAt = state === "edited" ? new Date(writtenAt.getTime() + 60 * 60 * 1000) : null
    const document = documentOf(fixture.paragraphs)
    if (title === "Styret har haft möte") {
      const meeting = await demoEventLink(database, "Decembermötet")
      const chair = await demoMention(database, "csk-seed-singer-011")
      if (meeting) document.content?.push(paragraph(linkNode(meeting, meeting)))
      if (chair) document.content?.push(paragraph(textNode("Frågor till Styret? Kontakta "), chair, textNode(".")))
    }
    const body = postDocument.normalize(document)
    if (!body) throw new Error(`Invalid demo Post: ${title}`)
    const row = await database.transaction(async (tx) => {
      const [row] = await tx
        .insert(post)
        .values({
          id,
          originalLocale: "sv",
          authorId,
          publisherGroupId: publisher ?? null,
          audienceAll: targets.length === 0,
          audienceMembership,
          visibility: fixture.visibility,
          status: STATUS_OF[state ?? "published"],
          firstPublishedAt: state === "draft" ? null : writtenAt,
          publishedAt,
          pinnedAt: fixture.pinned ? publishedAt : null,
          editedAt,
          lastEditorId: editedAt && authorId,
          revision: state === "edited" || state === "recalled" ? 1 : 0,
          createdAt: writtenAt,
          updatedAt: editedAt ?? writtenAt
        })
        .onConflictDoNothing({ target: post.id })
        .returning({ id: post.id })
      if (!row) return null
      await tx.insert(postContent).values({ postId: id, locale: "sv", title, body })
      if (targets.length > 0) await tx.insert(postTarget).values(targets.map((target) => ({ postId: id, ...target })))
      return row
    })
    if (row) created++
  }
  return { created }
}

/** The demo accounts have read what is more than a week old and everyone may see, so only recent Posts are new. */
export async function readOlderPosts(database: SeedDatabase) {
  const older = await database
    .select({ postId: post.id, publishedAt: post.publishedAt })
    .from(post)
    .where(and(eq(post.audienceAll, true), lt(post.publishedAt, publishedDaysAgo(READ_AFTER_DAYS))))
  const reads = DEMO_ACCOUNTS.flatMap(({ id: userId }) =>
    older.map(({ postId, publishedAt }) => ({ userId, postId, readAt: publishedAt ?? undefined }))
  )
  if (reads.length > 0) await database.insert(postRead).values(reads).onConflictDoNothing()
}

function documentOf(paragraphs: string[]): JSONContent {
  return { type: "doc", content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) }
}

async function authorOf(database: SeedDatabase, author: Fixture["author"]) {
  if ("member" in author) return author.member
  if ("account" in author) return accountId(author.account)
  return holderOf(database, author.position, author.in)
}

async function holderOf(database: SeedDatabase, code: PositionCode, contextGroupId: string | undefined) {
  const today = stockholmToday()
  const [holder] = contextGroupId
    ? await database
        .select({ userId: positionAppointment.userId })
        .from(positionAppointment)
        .where(
          and(
            eq(positionAppointment.positionCode, code),
            eq(positionAppointment.contextGroupId, contextGroupId),
            activeOn(positionAppointment, today)
          )
        )
    : []
  return holder?.userId ?? accountId("admin")
}

async function listGroups(database: SeedDatabase) {
  const year = currentOrganisationYear(stockholmToday())
  const rows = await database
    .select({
      id: group.id,
      type: group.type,
      name: group.name,
      choirId: group.choirId,
      year: group.organisationYear,
      voice: section.voice
    })
    .from(group)
    .leftJoin(section, eq(section.groupId, group.id))
    .where(eq(group.active, true))
  const choir = (name: string) => rows.find((row) => row.type === GroupType.Choir && row.name === name)?.id
  return {
    annual: (type: GroupType) => rows.find((row) => row.type === type && row.year === year)?.id,
    choir,
    sectionOf: (choirName: string, voice: string) =>
      rows.find((row) => row.choirId === choir(choirName) && row.voice === voice)?.id
  }
}
