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

/**
 * Who the Post is for. The API supplies the complete audience for Post managers and for a Post everyone may read, and
 * matching targets for other readers.
 */
export function PostAudience({
  aimAtActive,
  audienceAll,
  targets,
  showVisibility = false,
  className
}: {
  aimAtActive: boolean
  audienceAll: boolean
  targets: NamedTarget[]
  /** Also says when everyone may read a Post that is for these targets. */
  showVisibility?: boolean
  className?: string
}) {
  const t = useTranslations("Posts")
  const audience = useTranslations("Audience")
  const capabilityLabel = useVoiceCapabilityLabel()
  const isForAll = audienceAll && targets.length === 0
  const labels = isForAll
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
    <div role="group" aria-label={t("audienceLabel")} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {labels.map((label, index) => (
        <Badge
          key={index}
          variant="outline"
          className="h-auto max-w-full bg-muted/40 py-0.5 font-normal whitespace-normal break-words"
        >
          {label}
        </Badge>
      ))}
      {showVisibility && aimAtActive ? (
        <span className="text-xs text-muted-foreground">{audience("forActive")}</span>
      ) : null}
      {showVisibility && audienceAll && (!isForAll || aimAtActive) ? (
        <span className="text-xs text-muted-foreground">{t("visibleToAll")}</span>
      ) : null}
    </div>
  )
}
