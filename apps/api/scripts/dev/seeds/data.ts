import { createHash } from "node:crypto"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import type { MembershipSelection } from "@csk-hub/shared/shared/visibility"
import type { Database } from "@/core/db"

export type SeedDatabase = Database

export const CURRENT_MEMBERS: MembershipSelection = { active: true, passive: true, former: false }

const FIRST_NAMES = {
  upper: ["Elin", "Linnea", "Saga", "Wilma", "Maja", "Tove", "Klara", "Sofia", "Ida", "Hanna"],
  lower: ["Hugo", "Noah", "Viktor", "Simon", "Oskar", "Filip", "Johan", "Erik", "Anton", "Nils"]
}
const CHOIR_SECTIONS = [
  { choir: "DK", sections: ["A1", "A2", "S1", "S2"] },
  { choir: "KK", sections: ["A", "B", "S", "T"] },
  { choir: "MK", sections: ["B1", "B2", "T1", "T2"] }
] as const

export function demoPlacement(index: number) {
  const definition = CHOIR_SECTIONS[index % CHOIR_SECTIONS.length]
  if (!definition) throw new Error("Invalid demo roster slot")
  const { choir, sections } = definition
  const section = sections[Math.floor(index / CHOIR_SECTIONS.length) % sections.length]
  if (!section) throw new Error("Invalid demo section slot")
  const round = Math.floor(index / (CHOIR_SECTIONS.length * sections.length))
  const voice = (section.length === 1 ? `${section}${(round % 2) + 1}` : section) as VoiceDivision
  return { choir, voice }
}

// Leave the login identities stable; place these accounts in the remaining five roster slots.
const DEMO_ACCOUNT_SLOTS: Record<string, number> = {
  "csk-seed-account-admin": 102,
  "csk-seed-account-webmasteriet": 103,
  "csk-seed-account-konsertmastare": 100,
  "csk-seed-account-sexmasteriet": 101,
  "csk-seed-account-medlem": 104
}

export function placementFor(userId: string) {
  const match = /^csk-seed-singer-(\d{3})$/.exec(userId)
  const index = match ? Number(match[1]) - 1 : DEMO_ACCOUNT_SLOTS[userId]
  return index !== undefined && index >= 0 && index < 105 ? demoPlacement(index) : undefined
}
const LAST_NAMES = ["Andersson", "Berg", "Dahl", "Ek", "Lind", "Nilsson", "Sjöberg", "Åström", "Holm", "Lund"]

export type SeedUser = {
  id: string
  email: string
  username: string
  name: string
  role: "admin" | "user"
  joined: string
}

export const SEED_PASSWORD = "password"
export const SEED_USERS: SeedUser[] = Array.from({ length: 100 }, (_, index) => {
  const number = String(index + 1).padStart(3, "0")
  const { voice } = demoPlacement(index)
  const names = voice.startsWith("S") || voice.startsWith("A") ? FIRST_NAMES.upper : FIRST_NAMES.lower
  return {
    id: `csk-seed-singer-${number}`,
    email: `singer-${number}@example.com`,
    username: `singer${number}`,
    name: `${names[index % names.length]} ${LAST_NAMES[Math.floor(index / names.length)]}`,
    role: index < 3 ? "admin" : "user",
    joined: `${2021 + (index % 5)}-08-25`
  }
})

/** Singers who take or took time off. They keep their Choir, and get no Positions. */
export const PASSIVE_MEMBERS = {
  sinceThisYear: "csk-seed-singer-021",
  forTwoYears: "csk-seed-singer-026",
  returned: "csk-seed-singer-034"
} as const

/** People who sang until the previous Organisational year ended. The first is deactivated. */
export const FORMER_MEMBERS: readonly [SeedUser, SeedUser] = [
  former("disa", "Disa Dahlgren"),
  former("love", "Love Lundin")
]

function former(username: string, name: string): SeedUser {
  return {
    id: `csk-seed-former-${username}`,
    email: `${username}@example.com`,
    username,
    name,
    role: "user",
    joined: "2022-08-25"
  }
}

/** Always the same people, so that anyone can sign in as someone with the Position. The Dirigent is the first below. */
export const POSITION_HOLDERS: Partial<Record<PositionCode, string>> = {
  [PositionCode.Chair]: "csk-seed-singer-011",
  [PositionCode.ViceChair]: "csk-seed-singer-012",
  [PositionCode.Secretary]: "csk-seed-singer-013",
  [PositionCode.OrganisationGigCoordinator]: "csk-seed-singer-014",
  [PositionCode.Conductor]: "csk-seed-singer-015",
  [PositionCode.SectionParent]: "csk-seed-singer-018"
}

/** One for each Choir, which they are in without a Voice. */
export const DIRIGENTS = ["csk-seed-singer-015", "csk-seed-singer-016", "csk-seed-singer-017"]

/** A number from 0 up to 1 that is always the same for a key, so the data varies without being random. */
export function share(key: string) {
  return Number.parseInt(createHash("sha256").update(key).digest("hex").slice(0, 8), 16) / 2 ** 32
}

/** Stable IDs let repeated local seeds add missing fixtures without duplicating archived groups or Posts. */
export function seedId(key: string): string {
  const hex = createHash("sha256").update(`csk-hub-demo:${key}`).digest("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function pick<T>(values: readonly T[], key: string) {
  return values[Math.floor(share(`${key}:pick`) * values.length)] as T
}

/** Existing fictional people who can also sign in on shared DEV. These do not add people or grant application Admin roles. */
export const ROLE_DEMO_LOGINS = [
  { userId: "csk-seed-singer-015", purpose: "conductor" },
  { userId: "csk-seed-singer-018", purpose: "section parent" },
  { userId: "csk-seed-singer-014", purpose: "gig coordinator" },
  { userId: PASSIVE_MEMBERS.sinceThisYear, purpose: "passive member" },
  { userId: FORMER_MEMBERS[1].id, purpose: "former member" }
] as const

export const ROLE_DEMO_LOGIN_IDS = new Set<string>(ROLE_DEMO_LOGINS.map(({ userId }) => userId))
