import type { VOICES } from "../../shared/enum-values"
import { GROUP_POLICIES } from "./catalogue"
import { hasExplicitGroupName, sectionName } from "./group-names"
import { GroupType, PositionCode } from "./identifiers"
import { yearLabel } from "./organisation-year"

export type GroupTypeKey = keyof typeof GroupType
export type PositionCodeKey = keyof typeof PositionCode

const groupKeys = new Map(Object.entries(GroupType).map(([key, value]) => [value, key as GroupTypeKey]))
const positionKeys = new Map(Object.entries(PositionCode).map(([key, value]) => [value, key as PositionCodeKey]))

export function groupTypeKey(type: GroupType): GroupTypeKey {
  const key = groupKeys.get(type)
  if (!key) throw new Error(`Unknown Group type: ${type}`)
  return key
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
}

export type GroupLabelTranslator = (
  key: `types.${GroupTypeKey}` | "labels.annual",
  values?: Record<string, string | number>
) => string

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
