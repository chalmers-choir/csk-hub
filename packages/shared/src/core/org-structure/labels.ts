import type { VOICES } from "../../shared/enum-values"
import { GROUP_POLICIES } from "./catalogue"
import { hasExplicitGroupName, sectionName } from "./group-names"
import type { IsoDate } from "../dates"
import { GroupType, PositionCode } from "./identifiers"
import { currentOrganisationYear, yearLabel } from "./organisation-year"

export type GroupTypeKey = keyof typeof GroupType
export type PositionCodeKey = keyof typeof PositionCode

type KeyOfType<Type extends GroupType> = {
  [Key in GroupTypeKey]: (typeof GroupType)[Key] extends Type ? Key : never
}[GroupTypeKey]

const groupKeys = new Map(Object.entries(GroupType).map(([key, value]) => [value, key as GroupTypeKey]))
const positionKeys = new Map(Object.entries(PositionCode).map(([key, value]) => [value, key as PositionCodeKey]))

/** The name of the type in `GroupType`, which the messages go by. */
export function groupTypeKey<Type extends GroupType>(type: Type) {
  const key = groupKeys.get(type)
  if (!key) throw new Error(`Unknown Group type: ${type}`)
  return key as KeyOfType<Type>
}

export function positionCodeKey(code: PositionCode): PositionCodeKey {
  const key = positionKeys.get(code)
  if (!key) throw new Error(`Unknown Position code: ${code}`)
  return key
}

export type GroupLabelInput = {
  type: GroupType
  name: string | null
  organisationYear: number | null
  choirName?: string | null
  sectionVoice?: (typeof VOICES)[number] | null
  /** Since when a committee without a year is over, and its members are pateter. */
  archivedOn?: IsoDate | null
}

export type GroupLabelTranslator = (
  key: `types.${GroupTypeKey}` | "labels.annual",
  values?: Record<string, string | number>
) => string

/** Names an annual Group with its year, as in someone's history. */
export function formatGroupLabel(group: GroupLabelInput, translate: GroupLabelTranslator): string {
  if (group.type === GroupType.Section) return sectionName(group.choirName, group.sectionVoice)
  if (hasExplicitGroupName(group.type)) return group.name ?? ""
  const type = translate(`types.${groupTypeKey(group.type)}`)
  if (GROUP_POLICIES[group.type].lifetime === "annual") {
    if (group.organisationYear === null) throw new Error("Annual Group has no organisational year.")
    return translate("labels.annual", { type, year: yearLabel(group.organisationYear) })
  }
  return type
}

/**
 * Names a Group as the one that acts. This year's Board publishes as the Board, and the year is only added to tell
 * another year's apart.
 */
export function formatActingGroupLabel(
  group: GroupLabelInput,
  today: IsoDate,
  translate: GroupLabelTranslator
): string {
  const isThisYears = group.organisationYear === currentOrganisationYear(today)
  return isThisYears ? translate(`types.${groupTypeKey(group.type)}`) : formatGroupLabel(group, translate)
}
