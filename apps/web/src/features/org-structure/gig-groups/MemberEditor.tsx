import type { RosterMember } from "@csk-hub/shared/features/org-structure/model"
import { VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { Undo2Icon, XIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { NativeSelect, NativeSelectOption } from "@/shared/ui/base/native-select"
import { cn } from "@/shared/utils"

/** One singer while editing: another Voice they can sing, or out of the group. */
export function MemberEditor({
  member,
  voice,
  leaving,
  capabilities,
  onVoiceChange,
  onLeavingChange
}: {
  member: RosterMember
  voice: VoiceDivision
  leaving: boolean
  capabilities: VoiceDivision[]
  onVoiceChange: (voice: VoiceDivision) => void
  onLeavingChange: (leaving: boolean) => void
}) {
  const t = useTranslations("OrgAdmin.gigGroups")
  const options = VOICE_DIVISIONS.filter((option) => option === member.voice || capabilities.includes(option))

  return (
    <li className="flex items-center gap-1">
      <span className={cn("min-w-0 flex-1 truncate", leaving && "text-muted-foreground line-through")}>
        {member.name}
      </span>
      {!leaving && options.length > 1 ? (
        <NativeSelect
          size="sm"
          aria-label={t("voiceOf", { name: member.name })}
          value={voice}
          onChange={(event) => onVoiceChange(event.target.value as VoiceDivision)}
        >
          {options.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {option}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t(leaving ? "keep" : "takeOut", { name: member.name })}
        onClick={() => onLeavingChange(!leaving)}
      >
        {leaving ? <Undo2Icon aria-hidden="true" /> : <XIcon aria-hidden="true" />}
      </Button>
    </li>
  )
}
