import type { PostReaderTarget } from "@csk-hub/api-client"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import { Badge } from "@/shared/ui/base/badge"
import { cn } from "@/shared/utils"

/** A target as a chip shows it: the Group already named in the reader's locale. */
export type NamedTarget = {
  groupName: string | null
  voiceFamily: PostReaderTarget["voiceFamily"]
  voiceCapability?: PostReaderTarget["voiceCapability"]
}

/** Names the Groups of the targets the API sends. */
export function useNamedTargets() {
  const groupLabel = useActingGroupLabel()
  return (targets: PostReaderTarget[]): NamedTarget[] =>
    targets.map(({ group, voiceFamily, voiceCapability }) => ({
      groupName: group ? groupLabel(group) : null,
      voiceFamily,
      voiceCapability
    }))
}

/** The API supplies the complete audience for Post managers and matching targets for other readers. */
export function PostAudience({
  audienceAll,
  targets,
  className
}: {
  audienceAll: boolean
  targets: NamedTarget[]
  className?: string
}) {
  const t = useTranslations("Posts")
  const capabilityLabel = useVoiceCapabilityLabel()
  const labels = audienceAll
    ? [t("allCsk")]
    : targets.map(({ groupName, voiceFamily, voiceCapability }) => {
        if (voiceCapability) return capabilityLabel(voiceCapability, groupName)
        if (voiceFamily)
          return groupName
            ? t("voiceInGroup", { voice: voiceFamily, group: groupName })
            : t("voiceInCsk", { voice: voiceFamily })
        return groupName ?? t("allCsk")
      })
  if (labels.length === 0) return null
  return (
    <div role="group" aria-label={t("audienceLabel")} className={cn("flex flex-wrap gap-1.5", className)}>
      {labels.map((label, index) => (
        <Badge
          key={index}
          variant="outline"
          className="h-auto max-w-full bg-muted/40 py-0.5 font-normal whitespace-normal break-words"
        >
          {label}
        </Badge>
      ))}
    </div>
  )
}
