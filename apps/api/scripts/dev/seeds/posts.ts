#!/usr/bin/env bun
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import type { JSONContent } from "@tiptap/core"
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import { post, postContent } from "@/core/db/schema/posts"
import { CURRENT_MEMBERS, SEED_USERS, type SeedDatabase, seedId } from "./data"
import { demoMention, demoPostLink, linkNode, paragraph, textNode } from "./references"
import { runSeed } from "./run"

// Fictional announcements, not actual CSK event information.
const ANNOUNCEMENTS = [
  [
    "Välkommen till en ny körtermin",
    "Manskören, Damkören och Kammarkören är igång igen. Vi ser fram emot en termin med repetitioner, konserter och gemensamma aktiviteter.",
    [
      "Kontrollera din kör och sektion på profilsidan.",
      "Berätta vilka röstdivisioner du kan sjunga.",
      "Hälsa våra nya sångare välkomna."
    ]
  ],
  [
    "Helkörsrep inför julkonserterna",
    "Nu börjar vi sjunga ihop den gemensamma julrepertoaren. Vi tar först de gemensamma satserna och avslutar med placeringen inför konserten. Ordinarie rep fortsätter som vanligt.",
    [
      "Ta med noter och penna.",
      "Lyssna på övningsfilerna före repetitionen.",
      "Meddela din Stämförälder om du inte kan komma."
    ]
  ],
  [
    "Nya noter finns hos Notfiskalerna",
    "Notfiskalerna har samlat terminens repertoar. Börja med att kontrollera att du har rätt stämma i varje arrangemang; en stämma i noterna är inte en ny sektion i kören.",
    [
      "MK: kontrollera T1, T2, B1 eller B2.",
      "DK: kontrollera S1, S2, A1 eller A2.",
      "KK: följ arrangemangets fördelning inom S, A, T och B."
    ]
  ],
  [
    "Anmäl intresse för vårens giggrupp",
    "Gigmästeriet fyller på de fasta giggrupperna inför terminen. Grupperna ska ha sångare från alla tre delkörer och en jämn stämfördelning.",
    [
      "Meddela vilken division du kan sjunga.",
      "Läs igenom repertoaren i förväg.",
      "Meddela din gigledare i god tid om du behöver hitta ersättare."
    ]
  ],
  [
    "Rephelg: packlista och matlag",
    "Vi förbereder rephelgen inför julkonserterna. Alla hjälper till med något under helgen: matlag, städning eller aktiviteter. Välj ett pass på nästa rep.",
    ["Notpärm, penna och vattenflaska.", "Öronproppar och bekväma skor.", "Meddela matbehov till din rephelgsgrupp."]
  ],
  [
    "Julpubben: hjälp med förberedelser",
    "Efter den sista julkonserten ordnar Sexmästeriet en gemensam julbuffé. Vi behöver några extra händer till dukning och undanplockning.",
    [
      "Hjälp till att ställa fram bord.",
      "Märk upp fika med ingredienser.",
      "Stanna gärna en stund och hjälp till att plocka undan."
    ]
  ],
  [
    "Styrets överlämning",
    "Till det nya styret: boka överlämning med era föregångare innan verksamhetsåret börjar. Tid för en gemensam fika kommer senare.",
    ["Ordförande samordnar Styrets arbete.", "Kassören följer ekonomin.", "Sekreteraren samlar mötesanteckningarna."]
  ],
  [
    "Konsertmästeriet söker medhjälpare",
    "Konsertmästeriet behöver hjälp med planering och praktiska förberedelser. Du kan vara medlem i gruppen utan att inneha en särskild post.",
    ["Hjälp till med publikvärdskap.", "Var med och förbered scenen.", "Stäm av arbetsfördelningen före konserten."]
  ],
  [
    "Rodd inför genrepet",
    "Vi hjälps åt att få scen, notställ och stolar på plats inför genrepet. Konsertmästeriet delar ut uppgifterna på nästa rep.",
    [
      "Kontrollera notställ och belysning.",
      "Räkna stolar och märk transportlådor.",
      "Lämna utrustningen på överenskommen plats."
    ]
  ],
  [
    "Rekrytering: välkomna nya sångare",
    "Rekryteringskommittén förbereder information för blivande medlemmar. En Admin bjuder in varje ny medlem till Hubben och placerar sångaren i kör och sektion.",
    [
      "Berätta om de tre körernas olika repertoarer.",
      "Hjälp nya sångare att hitta på repetitionen.",
      "Förmedla kontakt med rätt Stämförälder."
    ]
  ],
  [
    "Föräldramötet samlar Stämföräldrarna",
    "Stämföräldrarna från de tolv sektionerna och årets Sekreterare möts för att dela erfarenheter. Det finns en Stämförälder per sektion, även när sektionen sjunger en hel röstfamilj.",
    ["Ta med frågor från din sektion.", "Dela bra sätt att välkomna nya sångare.", "Stäm av stöd inför nästa konsert."]
  ],
  [
    "Utantillkommitténs övningstips",
    "Korta, regelbundna övningspass gör det lättare att lämna notpärmen. Utantillkommittén har samlat idéer som fungerar både ensam och tillsammans med sektionen.",
    [
      "Arbeta med en fras i taget.",
      "Öva text och rytm innan du lägger till tonerna.",
      "Sjung igenom tillsammans och hjälps åt."
    ]
  ],
  [
    "Arkivariet efterlyser gamla konsertprogram",
    "Arkivariet samlar minnen från tidigare konserter. Program, foton och anteckningar hjälper oss att förstå hur föreningens musik och traditioner har vuxit fram.",
    [
      "Skriv vilket år materialet kommer från.",
      "Ange fotograf när det är känt.",
      "Kontakta Arkivariet innan du lämnar original."
    ]
  ],
  [
    "Vårens sektionsrepetitioner",
    "Varje kör planerar extra tid för sektionsarbete. I KK kan en sektion arbeta i två divisioner utan att den delas upp i nya grupper.",
    [
      "Stämföräldrarna samlar frågor om svåra passager.",
      "Dirigenterna prioriterar gemensamma problem.",
      "Notfiskalerna hjälper till med aktuella noter."
    ]
  ],
  [
    "Valberedningen berättar om årets arbete",
    "Valberedningen samlar nomineringar inför Decembermötet i maj. Du som är nyfiken på ett uppdrag får gärna komma på styrets aspning först.",
    [
      "Fundera på vilket arbete du vill bidra med.",
      "Fråga nuvarande innehavare hur uppdraget fungerar.",
      "Lämna förslag till Valberedningen."
    ]
  ],
  [
    "Jubileumskommittén samlar idéer",
    "Vi behöver idéer till ett jubileumsprogram och vill samla minnen från tidigare körgenerationer.",
    [
      "Lämna förslag på musik och programpunkter.",
      "Lämna dokumentation till Arkivariet.",
      "Dela erfarenheter med nästa projektgrupp."
    ]
  ],
  [
    "Damkörens nya konsertprogram",
    "DK arbetar med ett program där S1, S2, A1 och A2 får tydliga egna linjer. Konsertmästaren och Notfiskalen samordnar program och noter.",
    ["Kontrollera senaste versionen av noterna.", "Markera gemensamma andningar.", "Ta frågor till nästa repetition."]
  ],
  [
    "Manskören förbereder vårframträdandet",
    "MK:s fyra sektioner arbetar vidare med vårens program. T1, T2, B1 och B2 övar först separat innan kören samlar klangen igen.",
    [
      "Följ Dirigentens repetitionsordning.",
      "Öva ingångarna mellan sektionerna.",
      "Hjälp en sektionskamrat med svåra passager."
    ]
  ],
  [
    "Kammarkören arbetar med gemensam klang",
    "KK sjunger i sektionerna S, A, T och B. Varje sångare är placerad i en division, så det går att fördela ett arrangemangs delade stämmor utan att byta sektion.",
    [
      "Lyssna på klangen genom hela frasen.",
      "Håll kontakten med din sektionskamrat.",
      "Stäm av divisionerna för varje arrangemang."
    ]
  ],
  [
    "Planeringen för nästa turné börjar",
    "Turnékommittén undersöker idéer för nästa gemensamma resa. Den ekonomiskt ansvariga samlar underlag innan föreningen fattar beslut om upplägget.",
    ["Samla förslag på repertoar.", "Undersök praktiska behov för transport.", "Lämna uppskattningar till kommittén."]
  ],
  [
    "Webmästeriets tips för Hubben",
    "På din profilsida ser du körer, grupper och poster. Röstförmågor är dina egna uppgifter; den division du är placerad i ändras av en Admin.",
    [
      "Uppdatera vilka divisioner du kan sjunga.",
      "Kontrollera att din organisationsinformation stämmer.",
      "Kontakta en Admin om din placering behöver ändras."
    ]
  ],
  [
    "Vårbalen: toastmasters och gyckel",
    "Vårbalen närmar sig. Värdkören planerar sittningen och söker hjälp med dukning, sånghäften och kvällens gyckel.",
    ["Bidra med idéer till programmet.", "Ange matbehov i god tid.", "Hjälp till med förberedelser och återställning."]
  ],
  [
    "Gigmästarna samordnar körernas uppdrag",
    "Gigmästeriet samordnar förfrågningar från både kåren och externa kunder. Håll koll på de gig som din giggrupp har fått och meddela gigledaren om du inte kan delta.",
    [
      "Kontakta rätt Gigmästare för din kör.",
      "Var tydlig med vilka divisioner du kan täcka.",
      "Invänta besked innan ett nytt gig bekräftas."
    ]
  ],
  [
    "Tack för en fin körtermin",
    "Tack till alla sångare, Dirigenter, Stämföräldrar och medhjälpare för terminens arbete. Nästa termin fortsätter vi med tre körer och en gemensam förening.",
    [
      "Återlämna gemensamma noter enligt instruktion.",
      "Lämna erfarenheter till din grupp.",
      "Håll utkik i Nyhetsflödet efter nästa gemensamma information."
    ]
  ],
  [
    "Sång på Pubrundan",
    "Vi vill göra några spontana framträdanden på campus under Pubrundan. Samling vid Kårhuset efter föreläsningarna, ta gärna med Utantill.",
    ["Meddela vilken stämma du kan sjunga.", "Vi bestämmer låtarna när vi ses."]
  ],
  [
    "Lucia: vilka tider kan du sjunga?",
    "Gigmästeriet förbereder luciatågen. Svara på tillgängligheten så att vi kan sätta ihop balanserade grupper.",
    ["Ange om du kan sjunga på morgonen, dagen eller kvällen.", "Lämna marginal för restid mellan gigen."]
  ],
  [
    "Januarimötet: handlingar och motioner",
    "Nu när höstterminen är igång är det dags för Januarimötet. Läs verksamhetsberättelsen och ställ gärna frågor om det gångna året.",
    ["Handlingarna finns i medlemsdriven.", "Motioner lämnas till styret före mötet."]
  ],
  [
    "Koristdirigenter till turnén",
    "Vill du dirigera ett stycke på sommarturnén? Turnékommittén samlar intresse så att vi kan dela upp vårens repetitionspass.",
    ["Föreslå ett stycke som passar turnékören.", "Meddela om du vill hålla i ett repetitionspass."]
  ],
  [
    "Stämföräldrar: närvaron inför terminsslutet",
    "Kontrollera att närvaron för era rep är ifylld. Saknas något, stäm av med berörda korister innan uppgifterna sammanställs.",
    ["Skilj mellan ett svar inför repet och faktisk närvaro.", "Meddela sekreteraren när sammanställningen är klar."]
  ]
] as const

// Keep IDs for renamed examples so reruns do not replace or duplicate existing local posts.
const PREVIOUS_TITLES: Record<string, string> = {
  "Helkörsrep inför julkonserterna": "Gemensam repetition inför höstkonserten",
  "Rephelg: packlista och matlag": "Rephelg: packlista och förberedelser",
  "Julpubben: hjälp med förberedelser": "Sexmästeriet bjuder in till körfika",
  "Styrets överlämning": "Styrets överlämning är klar",
  "Rodd inför genrepet": "Roddgruppernas gemensamma genomgång",
  "Jubileumskommittén samlar idéer": "Tack för jubileumskonserten",
  "Vårbalen: toastmasters och gyckel": "Festgrupperna planerar terminsavslutningen"
}

/** At 16:00 or 16:30 UTC, whole days before today. */
export function publishedDaysAgo(days: number, minutes = 0) {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days, 16, minutes))
}

/** Reruns preserve edits. */
export async function seedPosts(database: SeedDatabase) {
  return database.transaction(async (tx) => {
    const candidates = await tx
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(
        and(
          inArray(
            user.id,
            SEED_USERS.slice(0, 3).map(({ id }) => id)
          ),
          or(eq(user.banned, false), isNull(user.banned))
        )
      )
      .orderBy(asc(user.id))
    const authors = candidates.filter(({ role }) => role?.split(",").includes("admin"))
    if (!authors.length) throw new Error("No example Admin exists; run `bun run ops seed-users --yes` first.")
    let created = 0
    for (const [index, [title, introduction, items]] of ANNOUNCEMENTS.entries()) {
      const publishedAt = publishedDaysAgo(2 + (ANNOUNCEMENTS.length - 1 - index) * 18, index % 2 ? 30 : 0)
      const content: JSONContent[] = [paragraph(textNode(introduction))]
      if (index % 5 !== 0) {
        if (index % 3 === 0) {
          content.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Inför nästa träff" }] })
        }
        content.push({
          type: index % 3 === 0 ? "orderedList" : "bulletList",
          ...(index % 3 === 0 ? { attrs: { start: 1, type: null } } : {}),
          content: items.map((text) => ({ type: "listItem", content: [paragraph(textNode(text))] }))
        })
      } else {
        content.push(paragraph(textNode(items.join(" "))))
      }
      if (index % 7 === 0)
        content.push({
          type: "paragraph",
          content: [{ type: "text", text: "Fiktivt exempel i demomiljön.", marks: [{ type: "italic" }] }]
        })
      if (title === "Stämföräldrar: närvaron inför terminsslutet") {
        const secretary = await demoMention(tx, "csk-seed-singer-013")
        const meeting = await demoPostLink(tx, seedId("post:Föräldramötet samlar Stämföräldrarna"))
        if (secretary)
          content.push(paragraph(textNode("Frågor om sammanställningen? Kontakta "), secretary, textNode(".")))
        if (meeting) content.push(paragraph(textNode("Se även "), linkNode(meeting, meeting), textNode(".")))
      }
      const body = postDocument.normalize({ type: "doc", content })
      if (!body) throw new Error(`Invalid demo Post: ${title}`)
      const rows = await tx
        .insert(post)
        .values({
          id: seedId(`post:${PREVIOUS_TITLES[title] ?? title}`),
          originalLocale: title === "Arkivariet efterlyser gamla konsertprogram" ? "en" : "sv",
          authorId: authors[index % authors.length]?.id,
          audienceAll: true,
          audienceMembership: CURRENT_MEMBERS,
          status: "Published",
          publishedAt,
          firstPublishedAt: publishedAt,
          createdAt: publishedAt,
          updatedAt: publishedAt
        })
        .onConflictDoNothing({ target: post.id })
        .returning({ id: post.id })
      if (rows[0]) {
        const postId = rows[0].id
        if (title === "Arkivariet efterlyser gamla konsertprogram") {
          await tx.insert(postContent).values({
            postId,
            locale: "en",
            title: "Concert programmes wanted for the archive",
            body: {
              type: "doc",
              content: [
                paragraph(
                  textNode(
                    "Please tell the archives team if you have a concert programme, photograph or note from a previous concert. Include the year and photographer where known."
                  )
                )
              ]
            }
          })
        } else {
          await tx.insert(postContent).values({ postId, locale: "sv", title, body })
          if (title === "Välkommen till en ny körtermin") {
            await tx.insert(postContent).values([
              {
                postId,
                locale: "en",
                title: "Welcome to a new choir term",
                body: {
                  type: "doc",
                  content: [
                    paragraph(
                      textNode(
                        "We look forward to rehearsals, concerts and activities together. Check your choir and section on your profile, and welcome our new singers."
                      )
                    )
                  ]
                }
              },
              {
                postId,
                locale: "de",
                title: "Willkommen zum neuen Chorsemester",
                body: {
                  type: "doc",
                  content: [
                    paragraph(
                      textNode(
                        "Wir freuen uns auf gemeinsame Proben, Konzerte und Aktivitäten. Prüfe deinen Chor und deine Stimmgruppe im Profil und begrüße unsere neuen Sängerinnen und Sänger."
                      )
                    )
                  ]
                }
              }
            ])
          }
        }
      }
      created += rows.length
    }
    return { created }
  })
}

/** Seeds and says what was added. */
export async function runSeedPosts(database: Db) {
  console.log(`Created ${(await seedPosts(database)).created} of ${ANNOUNCEMENTS.length} example Posts.`)
}

if (import.meta.main) await runSeed("seed-posts", runSeedPosts)
