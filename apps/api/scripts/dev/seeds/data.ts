import { createHash } from "node:crypto"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import type { Database } from "@/core/db"

export type SeedDatabase = Database

const FIRST_NAMES = ["Alex", "Elin", "Hugo", "Linnea", "Noah", "Saga", "Viktor", "Wilma", "Sam", "Maja"]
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
  return {
    id: `csk-seed-singer-${number}`,
    email: `singer-${number}@example.com`,
    username: `singer${number}`,
    name: `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length)]}`,
    role: index < 3 ? "admin" : "user",
    joined: `${2021 + (index % 5)}-08-25`
  }
})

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

/** Always the same people, so that anyone can sign in as someone with the Position. The Dirigent leads their own Choir. */
export const POSITION_HOLDERS: Partial<Record<PositionCode, string>> = {
  [PositionCode.Chair]: "csk-seed-singer-011",
  [PositionCode.ViceChair]: "csk-seed-singer-012",
  [PositionCode.Secretary]: "csk-seed-singer-013",
  [PositionCode.OrganisationGigCoordinator]: "csk-seed-singer-014",
  [PositionCode.Conductor]: "csk-seed-singer-015"
}

/** A number from 0 up to 1 that is always the same for a key, so the data varies without being random. */
export function share(key: string) {
  return Number.parseInt(createHash("sha256").update(key).digest("hex").slice(0, 8), 16) / 2 ** 32
}

/** Stable IDs let repeated local seeds add missing fixtures without duplicating archived groups or Posts. */
export function seedId(key: string): string {
  const hex = createHash("sha256").update(`csk-hub-demo:${key}`).digest("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
