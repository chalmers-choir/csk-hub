import { EXPLICIT_GROUP_NAME_TYPES } from "@csk-hub/shared/core/org-structure/group-names"
import {
  BOOK_COMMITTEE_TYPES,
  type GroupPolicy,
  type PositionDefinition
} from "@csk-hub/shared/core/org-structure/catalogue"
import { GroupType, type PositionCode } from "@csk-hub/shared/core/org-structure/identifiers"
import { sql } from "drizzle-orm"
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core"
import { user } from "./auth"
import { voice, voiceDivision, voiceFamily } from "./voice"

// Every write to these tables goes through the org-structure feature, which enforces the rules the
// database cannot express.
//
// Drizzle cannot express every database invariant. Besides the Voice domains in the voice schema,
// `drizzle/20261116194645_redesign-organisation-appointments/migration.sql` maintains
// NULLS NOT DISTINCT name uniqueness, range exclusions and organisation policy triggers.
// `drizzle/20270101023033_keep-participation-after-erasure/migration.sql` limits both person triggers to
// the columns they check, and `drizzle/20270101024101_add-organisation-rule-tables/migration.sql`
// makes the triggers and the Board exclusion read the rule tables below, and fills those tables.
// `drizzle/20270101033037_add-rule-years/migration.sql` makes the appointment trigger heed a Position's years.
// `drizzle/20270101034957_split-choir-placements/migration.sql` replaces the direct Membership function and adds the
// overlap exclusion and triggers of Choir placements and their Voice periods. Drizzle neither generates nor
// diffs these additions; preserve them in later migrations.

export const groupType = pgEnum("group_type", GroupType)

// The shared catalogue's rules, for the triggers, foreign keys and queries that need them. Only
// migrations write these tables, and a test compares them with the catalogue.

/** Named apart from the enum, because a PostgreSQL table also defines a type of its own name. */
export const groupTypePolicy = pgTable("group_type_policy", {
  type: groupType("type").primaryKey(),
  scope: text("scope").$type<GroupPolicy["scope"]>().notNull(),
  lifetime: text("lifetime").$type<GroupPolicy["lifetime"]>().notNull(),
  directMembership: text("direct_membership").$type<GroupPolicy["directMembership"]>().notNull()
})

/** The first and last Organisational year a rule applies to, both included. Null means no limit. */
const ruleYears = { firstYear: integer("first_year"), lastYear: integer("last_year") }

function validYears({ firstYear, lastYear }: { firstYear: AnyPgColumn; lastYear: AnyPgColumn }) {
  return sql`${firstYear} BETWEEN 1000 AND 9998 AND ${lastYear} BETWEEN 1000 AND 9998 AND ${firstYear} <= ${lastYear}`
}

export const position = pgTable(
  "position",
  {
    code: text("code").$type<PositionCode>().primaryKey(),
    contextType: groupType("context_type")
      .notNull()
      .references(() => groupTypePolicy.type, { onDelete: "restrict" }),
    endPolicy: text("end_policy").$type<PositionDefinition["endPolicy"]>().notNull(),
    ...ruleYears
  },
  (table) => [
    unique("position_code_context_type_unique").on(table.code, table.contextType),
    check("position_years_check", validYears(table))
  ]
)

/**
 * The Groups a Position makes its holder a member of. One Group type may have several rows, for ranges of years that
 * don't overlap: `position_grant_years_excl`, hand-written in
 * `drizzle/20270101033037_add-rule-years/migration.sql`, refuses the rest.
 */
export const positionGrant = pgTable(
  "position_grant",
  {
    positionCode: text("position_code")
      .$type<PositionCode>()
      .notNull()
      .references(() => position.code, { onDelete: "restrict" }),
    groupType: groupType("group_type")
      .notNull()
      .references(() => groupTypePolicy.type, { onDelete: "restrict" }),
    ...ruleYears
  },
  (table) => [check("position_grant_years_check", validYears(table))]
)

export const group = pgTable(
  "group",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Section and other derived Group names are null.
    name: text("name"),
    type: groupType("type")
      .notNull()
      .references(() => groupTypePolicy.type, { onDelete: "restrict" }),
    // Null means CSK-wide. A Choir group itself is always CSK-wide, and a Section always belongs to one.
    choirId: uuid("choir_id").references((): AnyPgColumn => choir.groupId, { onDelete: "restrict" }),
    // Manual retirement applies only to non-annual Groups. Annual lifecycle comes from the year.
    active: boolean("active").default(true).notNull(),
    organisationYear: integer("organisation_year"),
    // Exactly on archived Groups, apart from any archived outside the command that does it.
    archivedOn: date("archived_on")
  },
  (table) => [
    // Hand-written in drizzle/20261116194645_redesign-organisation-appointments/migration.sql: the index is NULLS NOT DISTINCT, which Drizzle's
    // index builder cannot express, so two active CSK-wide groups (choir_id null) cannot share a
    // name while each Choir keeps its own namespace.
    uniqueIndex("group_name_choir_active_unique")
      .on(table.name, table.choirId)
      .where(sql`${table.active} AND ${table.name} IS NOT NULL`),
    uniqueIndex("group_annual_identity_unique")
      .on(table.type, table.organisationYear)
      .where(sql`${table.organisationYear} IS NOT NULL`),
    uniqueIndex("group_continuing_singleton_unique")
      .on(table.type)
      .where(
        sql`${table.type} = ${GroupType.ParentsMeeting} OR (${table.type} IN (${sql.join(
          BOOK_COMMITTEE_TYPES.map((type) => sql`${type}`),
          sql`, `
        )}) AND ${table.active})`.inlineParams()
      ),
    check(
      "group_organisation_year_check",
      sql`${table.organisationYear} IS NULL OR ${table.organisationYear} BETWEEN 1000 AND 9998`
    ),
    check("group_archived_on_check", sql`${table.archivedOn} IS NULL OR NOT ${table.active}`),
    check("group_annual_active_check", sql`${table.organisationYear} IS NULL OR ${table.active}`),
    index("group_choirId_idx").on(table.choirId),
    check(
      "group_name_policy_check",
      sql`
      CASE WHEN ${table.type} IN (${sql.join(
        EXPLICIT_GROUP_NAME_TYPES.map((type) => sql`${type}`.inlineParams()),
        sql`, `
      )})
        THEN ${table.name} IS NOT NULL AND length(btrim(${table.name})) > 0
        ELSE ${table.name} IS NULL END
    `
    ),
    check(
      "group_choir_csk_wide_check",
      sql`${table.type} <> ${GroupType.Choir} OR ${table.choirId} IS NULL`.inlineParams()
    ),
    check(
      "group_section_in_choir_check",
      sql`${table.type} <> ${GroupType.Section} OR ${table.choirId} IS NOT NULL`.inlineParams()
    )
  ]
)

export const choir = pgTable("choir", {
  groupId: uuid("group_id")
    .primaryKey()
    .references((): AnyPgColumn => group.id, { onDelete: "restrict" })
})

/** The Voice determines the Section's derived name with its Choir: KKB sings B, MKB1 sings B1. */
export const section = pgTable("section", {
  groupId: uuid("group_id")
    .primaryKey()
    .references(() => group.id, { onDelete: "restrict" }),
  voice: voice("voice").notNull()
})

/** Someone's time in a Choir. Being in one of its Sections is a Voice period within it. */
export const choirPlacement = pgTable(
  "choir_placement",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    choirId: uuid("choir_id")
      .notNull()
      .references(() => choir.groupId, { onDelete: "restrict" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date")
  },
  (table) => [
    index("choir_placement_choir_idx").on(table.choirId),
    check("choir_placement_erased_check", sql`${table.userId} IS NOT NULL OR ${table.endDate} IS NOT NULL`),
    check("choir_placement_period_check", sql`${table.endDate} IS NULL OR ${table.endDate} > ${table.startDate}`)
  ]
)

/**
 * What a singer sings from a day, until their next Voice or the end of the placement. Without a Voice
 * they are in the Choir but in none of its Sections from then on.
 */
export const voicePeriod = pgTable(
  "voice_period",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    placementId: uuid("placement_id")
      .notNull()
      .references(() => choirPlacement.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    // Stored rather than found by the Voice, so that dividing a Choir differently leaves its history alone.
    sectionId: uuid("section_id").references(() => section.groupId, { onDelete: "restrict" }),
    voice: voiceDivision("voice")
  },
  (table) => [
    uniqueIndex("voice_period_start_unique").on(table.placementId, table.startDate),
    index("voice_period_section_idx").on(table.sectionId),
    check("voice_period_voice_check", sql`(${table.sectionId} IS NULL) = (${table.voice} IS NULL)`)
  ]
)

/** Membership of every other Group. Appointment grants never copy rows here. */
export const directMembership = pgTable(
  "direct_membership",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => group.id, { onDelete: "restrict" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    // Required for gig groups; null elsewhere, enforced by the policy trigger.
    voice: voiceDivision("voice"),
    // Required for Rekryteringskommittén, whose Helpers are chosen as S, A, T or B; null elsewhere,
    // enforced by the policy trigger.
    voiceFamily: voiceFamily("voice_family")
  },
  (table) => [
    index("direct_membership_group_idx").on(table.groupId),
    // Nobody could end a period without a person, so it must already have an end.
    check("direct_membership_erased_check", sql`${table.userId} IS NOT NULL OR ${table.endDate} IS NOT NULL`),
    check("direct_membership_period_check", sql`${table.endDate} IS NULL OR ${table.endDate} > ${table.startDate}`)
  ]
)

/** One tenure across every Group the appointment grants. */
export const positionAppointment = pgTable(
  "position_appointment",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    positionCode: text("position_code").$type<PositionCode>().notNull(),
    // Copied from the Position by the policy trigger on every write, because the Board exclusion can
    // only read its own row.
    contextType: groupType("context_type")
      .notNull()
      .$default(() => sql`null`),
    contextGroupId: uuid("context_group_id")
      .notNull()
      .references(() => group.id, { onDelete: "restrict" }),
    organisationYear: integer("organisation_year"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date")
  },
  (table) => [
    foreignKey({
      name: "position_appointment_position_fkey",
      columns: [table.positionCode, table.contextType],
      foreignColumns: [position.code, position.contextType]
    }).onDelete("restrict"),
    index("position_appointment_user_idx").on(table.userId),
    check("position_appointment_erased_check", sql`${table.userId} IS NOT NULL OR ${table.endDate} IS NOT NULL`),
    check("position_appointment_period_check", sql`${table.endDate} IS NULL OR ${table.endDate} > ${table.startDate}`),
    check(
      "position_appointment_year_check",
      sql`${table.organisationYear} IS NULL OR ${table.organisationYear} BETWEEN 1000 AND 9998`
    )
  ]
)

// Hand-written in drizzle/20261116194645_redesign-organisation-appointments/migration.sql: btree_gist range exclusions
// on appointment occupancy and direct Membership overlap. In
// drizzle/20270101024101_add-organisation-rule-tables/migration.sql: the Board exclusion and the
// fixed-policy triggers on group, position_appointment and direct_membership. Drizzle does not diff
// these. Preserve them in later migrations.
