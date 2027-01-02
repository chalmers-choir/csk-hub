import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { mentionToken } from "@csk-hub/shared/features/references"
import { inArray } from "drizzle-orm"
import {
  conversation,
  conversationReadState,
  directConversation,
  groupConversation,
  groupMembership,
  message,
  messageReaction
} from "@/core/db/schema/messaging"
import { encryptMessageText } from "@/features/messaging/model/message-text"
import { accountId } from "./accounts"
import { FORMER_MEMBERS, type SeedDatabase, seedId } from "./data"
import { demoEventLink, demoPostLink, privateDemoEventLink, privateDemoPostLink } from "./references"

/**
 * Writes the tables directly: the Messages are spread over the past days, and nobody should be notified
 * of them.
 */

const HOUR = 60

const admin = accountId("admin")
const web = accountId("webmasteriet")
const concerts = accountId("konsertmastare")
const social = accountId("sexmasteriet")
const member = accountId("medlem")
const chair = "csk-seed-singer-011"
const singer = "csk-seed-singer-020"
const [, formerMember] = FORMER_MEMBERS

type References = {
  concert?: string
  ball?: string
  ballPost?: string
  committeePost?: string
  sectionRehearsal?: string
}

type Fixture = {
  /** A Group Conversation has a name, and its first member created it. */
  name?: string
  members: string[]
  /** Author, minutes ago, text; oldest first. */
  messages: [string, number, string | ((references: References) => string)][]
  replies?: Record<number, number>
  reactions?: { sequence: number; userId: string; emoji: Reaction }[]
  /** How many of the latest Messages these members haven't seen. */
  unread?: Record<string, number>
  /** Left after this many Messages. */
  left?: { userId: string; after: number }
}

const CONVERSATIONS: Fixture[] = [
  {
    members: [admin, web],
    messages: [
      [web, 50 * HOUR, "Hej! Kan du lägga till den nya medlemmen i Webmästeriet?"],
      [admin, 49 * HOUR, "Absolut, jag gör det i kväll."],
      [web, 3 * HOUR, "Tack! Såg att det är klart nu."]
    ],
    replies: { 2: 1 },
    reactions: [{ sequence: 2, userId: web, emoji: "❤️" }],
    unread: { [admin]: 1 }
  },
  {
    members: [concerts, member],
    messages: [
      [concerts, 28 * HOUR, `Hej ${mentionToken(member)}! Vill du hjälpa till med insläppet på nästa konsert?`],
      [member, 27 * HOUR, "Gärna! När behöver jag vara på plats?"],
      [
        concerts,
        2 * HOUR,
        ({ concert }) => `En timme innan dörrarna öppnar räcker fint.${concert ? ` Se ${concert} för tiderna.` : ""}`
      ],
      [concerts, 2 * HOUR - 1, "Ta med en svart tröja, så ser publiken vem de kan fråga."],
      [
        concerts,
        HOUR + 30,
        ({ committeePost }) =>
          `Fråga även ${mentionToken(chair)} om garderoben. Profil: /members/${chair}.${committeePost ? ` Internt för Konsertmästeriet: ${committeePost}` : ""}`
      ]
    ],
    replies: { 2: 1, 3: 2 },
    reactions: [{ sequence: 2, userId: concerts, emoji: "📗" }],
    unread: { [member]: 3 }
  },
  {
    members: [social, member],
    messages: [
      [member, 75 * HOUR, "Går det att få vegansk mat på sittningen?"],
      [social, 74 * HOUR, "Ja, skriv det i din anmälan så ordnar vi det."],
      [member, 5 * HOUR, "Perfekt. Får man ta med en vän?"]
    ],
    unread: { [social]: 1 }
  },
  {
    members: [chair, concerts],
    messages: [
      [chair, 30 * HOUR, "Kan du berätta om konserten på nästa styrelsemöte?"],
      [concerts, 29 * HOUR, "Ja, jag tar med budgeten också."],
      [chair, 4 * HOUR, "Toppen, då sätter jag upp det på dagordningen."]
    ],
    unread: { [concerts]: 1 }
  },
  {
    name: "Samåkning till repetitionshelgen",
    members: [member, web, concerts, social, singer, formerMember.id],
    messages: [
      [member, 100 * HOUR, "Hej alla! Vilka har bil till repetitionshelgen?"],
      [formerMember.id, 99 * HOUR, "Jag slutar i kören, så jag lämnar gruppen. Ha så kul!"],
      [singer, 98 * HOUR, "Jag kör och har tre platser kvar."],
      [web, 97 * HOUR, "Jag tar gärna en av dem!"],
      [concerts, 26 * HOUR, "Jag åker redan på fredagen om någon vill med tidigt."],
      [singer, 6 * HOUR, "Vi ses vid Kårhuset klockan nio på lördag."]
    ],
    replies: { 4: 3 },
    reactions: [
      { sequence: 3, userId: member, emoji: "🌭" },
      { sequence: 3, userId: web, emoji: "🌭" },
      { sequence: 3, userId: social, emoji: "👏" }
    ],
    unread: { [web]: 1, [social]: 2 },
    left: { userId: formerMember.id, after: 2 }
  },
  {
    name: "Sittningsplanering",
    members: [social, admin, chair, singer],
    messages: [
      [social, 52 * HOUR, ({ ball }) => `Här samlar vi allt om nästa sittning.${ball ? ` Evenemanget: ${ball}` : ""}`],
      [singer, 51 * HOUR, "Jag kan göra sånghäftet."],
      [chair, 25 * HOUR, "Lokalen är bokad från klockan 15."],
      [
        social,
        HOUR,
        ({ ballPost }) =>
          `Härligt, ${mentionToken(singer)}! Då skickar jag ut menyn i morgon.${ballPost ? ` Här är planeringen: ${ballPost}` : ""}`
      ]
    ],
    unread: { [admin]: 2 }
  },
  {
    name: "Luciatåg – repertoar",
    members: [member, concerts, singer],
    messages: [
      [concerts, 24 * HOUR, "Vi behöver bestämma ordningen på luciasångerna."],
      [singer, 23 * HOUR, "Jag kan ta med Utantill så går vi igenom det på repet."],
      [member, 2 * HOUR, "Ses vid Klok efter repet?"],
      [member, 2 * HOUR - 1, ({ sectionRehearsal }) => `Här är stämrepet: ${sectionRehearsal ?? "se kalendern"}`]
    ],
    replies: { 3: 2 },
    unread: { [concerts]: 2, [singer]: 1 }
  },
  {
    name: "Turné – idéer till programmet",
    members: [member, web, social, singer],
    messages: [
      [member, 30 * HOUR, "Har ni förslag på musik som fungerar i en mindre lokal?"],
      [web, 29 * HOUR, "Vi kan ta med ett par av våra gemensamma sånger."],
      [singer, 8 * HOUR, "Jag kan hålla i ett turnérep om det behövs."]
    ],
    unread: { [web]: 1, [social]: 2 }
  },
  {
    name: "Turné – reseplanering",
    members: [member, web, social, singer, admin],
    messages: [
      ...travelPlanningMessages(),
      [member, 45, "Jag sammanfattar allt i ett inlägg när vi är klara."],
      [web, 30, "Bra! Då hittar vi även den första frågan igen."]
    ],
    replies: { 56: 1, 57: 56 },
    reactions: [
      { sequence: 56, userId: web, emoji: "🫨" },
      { sequence: 56, userId: singer, emoji: "❤️" },
      { sequence: 56, userId: social, emoji: "🍕" }
    ],
    unread: { [admin]: 3, [social]: 1 }
  }
]

function travelPlanningMessages(): Fixture["messages"] {
  const topics = [
    "resvägen",
    "tågtiderna",
    "boendet",
    "replokalen",
    "maten",
    "packningen",
    "noterna",
    "konsertlokalen",
    "biljetterna",
    "budgeten",
    "gemensam frukost"
  ]
  return topics.flatMap((topic, index): Fixture["messages"] => {
    const time = (topics.length - index) * 12 * HOUR
    return [
      [member, time, `Ska vi planera ${topic} i dag?`],
      [web, time - 30, `Jag kollar alternativen för ${topic}.`],
      [social, time - 60, "Bra! Skriv här när du har ett förslag."],
      [singer, time - 90, "Jag hjälper gärna till om det behövs."],
      [web, time - 120, `Nu har jag ett första förslag om ${topic}. Vi tar det på nästa möte.`]
    ]
  })
}

/** Reruns leave an existing Conversation alone, also one that a pair started themselves. */
export async function seedMessages(database: SeedDatabase, now = new Date()) {
  const references: References = {
    concert: await demoEventLink(database, "CSK:s julkonsert"),
    ball: await demoEventLink(database, "Vårbalen"),
    ballPost: await demoPostLink(database, seedId("post:Festgrupperna planerar terminsavslutningen")),
    committeePost: await privateDemoPostLink(database, seedId("group-post:Konsertmästeriet: genrep och publikinsläpp")),
    sectionRehearsal: await privateDemoEventLink(database, "MKT1 stämrep")
  }
  const ids = CONVERSATIONS.map((fixture) => seedId(`conversation:${fixture.name ?? pairOf(fixture).join()}`))
  const existing = await database
    .select({ id: conversation.id })
    .from(conversation)
    .where(inArray(conversation.id, ids))
  const pairs = await database.select().from(directConversation)
  let created = 0
  for (const [index, fixture] of CONVERSATIONS.entries()) {
    const id = ids[index] as string
    const [firstMemberId, secondMemberId] = pairOf(fixture)
    const started =
      !fixture.name &&
      pairs.some((pair) => pair.firstMemberId === firstMemberId && pair.secondMemberId === secondMemberId)
    if (started || existing.some((row) => row.id === id)) continue
    await insertConversation(database, id, fixture, now, references)
    created++
  }
  return { created }
}

async function insertConversation(
  database: SeedDatabase,
  id: string,
  fixture: Fixture,
  now: Date,
  references: References
) {
  const { name, members, messages, replies = {}, reactions = [], unread = {}, left } = fixture
  const sentAt = messages.map(([, minutesAgo]) => new Date(now.getTime() - minutesAgo * 60_000))
  const startedAt = sentAt[0] as Date
  await database.insert(conversation).values({
    id,
    kind: name ? "group" : "direct",
    updatedAt: sentAt.at(-1),
    nextMessageSequence: messages.length + 1
  })
  if (name) {
    await database.insert(groupConversation).values({
      conversationId: id,
      name,
      createdByUserId: members[0],
      createdAt: startedAt,
      updatedAt: startedAt
    })
    await database.insert(groupMembership).values(
      members.map((userId) => ({
        conversationId: id,
        userId,
        joinedAt: startedAt,
        ...(left?.userId === userId
          ? { leftAt: sentAt[left.after - 1], historyVisibleThroughSequence: left.after }
          : {})
      }))
    )
  } else {
    const [firstMemberId, secondMemberId] = pairOf(fixture)
    await database.insert(directConversation).values({ conversationId: id, firstMemberId, secondMemberId })
  }
  await database.insert(message).values(
    messages.map(([authorUserId, , text], index) => ({
      id: seedId(`message:${id}:${index + 1}`),
      conversationId: id,
      sequence: index + 1,
      replyToSequence: replies[index + 1] ?? null,
      authorUserId,
      text: encryptMessageText(
        { conversationId: id, sequence: index + 1 },
        typeof text === "string" ? text : text(references)
      ),
      idempotencyKey: `demo:${id}:${index + 1}`,
      sentAt: sentAt[index]
    }))
  )
  if (reactions.length > 0) {
    await database.insert(messageReaction).values(
      reactions.map(({ sequence, userId, emoji }) => ({
        messageId: seedId(`message:${id}:${sequence}`),
        userId,
        emoji,
        createdAt: new Date((sentAt[sequence - 1] as Date).getTime() + 60_000)
      }))
    )
  }
  await database.insert(conversationReadState).values(
    members.map((userId) => ({
      conversationId: id,
      userId,
      lastReadSequence: left?.userId === userId ? left.after : messages.length - (unread[userId] ?? 0)
    }))
  )
}

/** The database requires the order. */
function pairOf({ members }: Fixture) {
  return members.toSorted() as [string, string]
}
