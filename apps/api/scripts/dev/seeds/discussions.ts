import { mentionToken } from "@csk-hub/shared/features/references"
import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { inArray } from "drizzle-orm"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { Transaction } from "@/core/db"
import { comment, commentReaction, postReaction } from "@/core/db/schema/comments"
import { event } from "@/core/db/schema/events"
import { eventDiscussionFacts } from "@/features/events"
import { postDiscussionFacts } from "@/features/posts"
import { accountId, DEMO_ACCOUNTS } from "./accounts"
import { FORMER_MEMBERS, seedId } from "./data"
import { demoEventLink, demoPostLink } from "./references"

type Target = { postId: string; eventId?: never } | { eventId: string; postId?: never }
type ReactionBy = readonly [userId: string, emoji: Reaction]
const MINUTE = 60_000

/** Fresh demo discussions are written directly, without activity delivery or notifications. */
export async function seedDiscussions(tx: Transaction, createdEventTitles: readonly string[]) {
  const now = Date.now()
  const ago = (minutes: number) => new Date(now - minutes * MINUTE)
  const member = accountId("medlem")
  const admin = accountId("admin")
  const concerts = accountId("konsertmastare")
  const social = accountId("sexmasteriet")
  const web = accountId("webmasteriet")
  const secretary = "csk-seed-singer-013"
  const former = FORMER_MEMBERS[1].id
  const boardPost = seedId("group-post:Styret har haft möte")
  const titles = ["Bastukalas", "MKT1 stämrep"].filter((title) => createdEventTitles.includes(title))
  const events = titles.length
    ? await tx.select({ id: event.id, title: event.title }).from(event).where(inArray(event.title, titles))
    : []
  const party = events.find(({ title }) => title === "Bastukalas")?.id
  const meetingLink = await demoEventLink(tx, "Decembermötet")
  const boardLink = await demoPostLink(tx, boardPost)
  const posts: (typeof postReaction.$inferInsert)[] = []
  const roots: (typeof comment.$inferInsert)[] = []
  const replies: (typeof comment.$inferInsert)[] = []
  const reactions: (typeof commentReaction.$inferInsert)[] = []

  // A local database may contain edited example posts. Never seed activity by a reader who cannot now see it.
  async function visibleToAll(target: Target, userIds: readonly string[]) {
    for (const userId of new Set(userIds)) {
      const access = await authorizationForValidatedUser(tx, userId).forCurrentRequest(tx)
      if (!access.actor || !access.can({ action: "app.access" })) return false
      const facts =
        target.postId !== undefined
          ? await postDiscussionFacts(tx, access, target.postId, "read")
          : await eventDiscussionFacts(tx, access.actor, target.eventId, "read")
      if (!facts || !access.can({ action: "discussion.access", context: facts })) return false
    }
    return true
  }

  function react(commentId: string, users: readonly ReactionBy[], minutes: number) {
    reactions.push(...users.map(([userId, emoji]) => ({ commentId, userId, emoji, createdAt: ago(minutes) })))
  }

  function add(
    target: Target,
    key: string,
    authorId: string,
    text: string,
    minutes: number,
    {
      parentCommentId,
      edited,
      by = []
    }: { parentCommentId?: string; edited?: boolean; by?: readonly ReactionBy[] } = {}
  ) {
    const id = seedId(`discussion:${key}`)
    const rows = parentCommentId ? replies : roots
    rows.push({
      id,
      ...target,
      parentCommentId,
      authorId,
      text,
      createdAt: ago(minutes),
      editedAt: edited ? ago(minutes - 5) : undefined
    })
    react(id, by, minutes - 10)
    return id
  }

  const board = { postId: boardPost }
  if (await visibleToAll(board, [...DEMO_ACCOUNTS.map(({ id }) => id), secretary])) {
    const long = add(
      board,
      "board/questions",
      member,
      "Kan vi samla frågor om körmötet här? Jag undrar särskilt när vi får dagordningen.",
      420,
      {
        edited: true,
        by: [
          [admin, "📗"],
          [web, "❤️"],
          [secretary, "📗"]
        ]
      }
    )
    const thread = [
      [secretary, "Dagordningen kommer i god tid, jag lägger upp den här i Hubben."],
      [web, `Tack! ${meetingLink ? `Här är själva mötet: ${meetingLink}` : "Jag håller koll i kalendern."}`],
      [concerts, "Går det bra att skicka en fråga i förväg om man inte hinner till mötesstart?"],
      [secretary, "Absolut, skicka den till mig så tar vi med den."],
      [social, "Jag hjälper gärna till med fika före mötet."],
      [member, "Toppen! Jag kan också hjälpa till med det."],
      [admin, `Bra initiativ, ${mentionToken(member)}!`],
      [web, "Jag tar med en extra förlängningssladd till projektorn."],
      [concerts, "Tack, då slipper vi leta efter en i sista stund."],
      [secretary, "Glöm inte att kika igenom handlingarna innan vi ses."],
      [member, "Japp, ser fram emot mötet!"],
      [social, "Vi ses där, allihop!"]
    ] as const
    for (const [index, [authorId, text]] of thread.entries()) {
      const id = add(board, `board/questions/${index + 1}`, authorId, text, 390 - index * 15, { parentCommentId: long })
      if (index === 10)
        react(
          id,
          [
            [web, "❤️"],
            [admin, "👏"]
          ],
          30
        )
    }
    add(board, "board/thanks", web, "Tack för en tydlig sammanfattning!", 120, {
      by: [
        [member, "❤️"],
        [social, "❤️"],
        [concerts, "👏"]
      ]
    })
    posts.push(
      ...(
        [
          [member, "📗"],
          [member, "❤️"],
          [web, "📗"],
          [admin, "🫨"],
          [concerts, "❤️"],
          [social, "🌭"],
          [secretary, "👏"]
        ] satisfies ReactionBy[]
      ).map(([userId, emoji]) => ({ postId: boardPost, userId, emoji, createdAt: ago(60) }))
    )
  }

  const bass = { postId: seedId("group-post:Alla basar: vi behöver fler till giget") }
  if (await visibleToAll(bass, [web, member])) {
    const root = add(bass, "bass/share", web, "Jag sjunger inte bas själv, men tipsar gärna några som kan.", 200)
    add(bass, "bass/reply", member, "Tack, jag ska också fråga runt på nästa rep.", 180, { parentCommentId: root })
  }

  const privatePost = { postId: seedId("group-post:Konsertmästeriet: genrep och publikinsläpp") }
  if (await visibleToAll(privatePost, [concerts])) {
    add(
      privatePost,
      "concerts/entrance",
      concerts,
      "Jag tar med listan till publikinsläppet. Vi stämmer av arbetsfördelningen på genrepet.",
      160
    )
  }

  const reunion = { postId: seedId("group-post:Jubileumskonsert: gamla körvänner är också välkomna") }
  if (await visibleToAll(reunion, [former, member])) {
    const root = add(reunion, "reunion/former", former, "Vad roligt! Jag kommer gärna och sjunger med igen.", 140, {
      by: [[member, "❤️"]]
    })
    add(reunion, "reunion/welcome", member, "Härligt, välkommen tillbaka!", 120, { parentCommentId: root })
  }

  if (party) {
    const target = { eventId: party }
    if (await visibleToAll(target, [member, social, web, admin])) {
      const root = add(target, "party/help", member, "Vill ni ha hjälp att fixa borden innan vi börjar?", 150, {
        by: [
          [social, "❤️"],
          [web, "🌭"]
        ]
      })
      add(target, "party/help/reply", social, `Gärna! ${mentionToken(member)}, kom en liten stund före start.`, 130, {
        parentCommentId: root,
        by: [[member, "❤️"]]
      })
      add(
        target,
        "party/information",
        web,
        boardLink
          ? `För er som missade styrets information: ${boardLink}`
          : "Håll gärna koll på nyheterna inför terminen.",
        120,
        { edited: true }
      )
      const removed = seedId("discussion:party/removed")
      roots.push({ id: removed, ...target, authorId: null, text: "", createdAt: ago(105), deletedAt: ago(65) })
      add(target, "party/removed/reply", admin, "Tack för att du sa till!", 90, { parentCommentId: removed })
    }
  }

  const sectional = events.find(({ title }) => title === "MKT1 stämrep")?.id
  if (sectional && (await visibleToAll({ eventId: sectional }, [member]))) {
    add({ eventId: sectional }, "sectional/notes", member, "Jag tar med min notpärm och de extra kopiorna.", 80)
  }

  // Roots must exist before their replies or reactions. The outer seed transaction keeps it atomic.
  if (roots.length) await tx.insert(comment).values(roots).onConflictDoNothing()
  if (replies.length) await tx.insert(comment).values(replies).onConflictDoNothing()
  if (posts.length) await tx.insert(postReaction).values(posts).onConflictDoNothing()
  if (reactions.length) await tx.insert(commentReaction).values(reactions).onConflictDoNothing()
}
