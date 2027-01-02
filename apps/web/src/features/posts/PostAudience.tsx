import type { MembershipSelection } from "@csk-hub/shared/shared/visibility"
import type { PostReaderTarget } from "@csk-hub/api-client"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { useTranslations } from "@/core/i18n/translations"
import { AudienceMembership } from "@/features/org-structure/audience-editor"
import { useTargetGroupLabel } from "@/features/org-structure/group-label"
import { Badge } from "@/shared/ui/base/badge"
import { cn } from "@/shared/utils"

/** A target as a chip shows it: the Group already named in the reader's locale. */
export type NamedTarget = {
  groupName: string | null
  voiceCapability?: PostReaderTarget["voiceCapability"]
}

/** Names the Groups of the targets the API sends. */
export function useNamedTargets() {
  const groupLabel = useTargetGroupLabel()
  return (targets: PostReaderTarget[]): NamedTarget[] =>
    targets.map((target) => ({
      groupName: groupLabel(target),
      voiceCapability: target.voiceCapability
    }))
}

/**
 * Who the Post is for. The API supplies the complete audience for Post managers, and matching targets for other
 * readers.
 */
export function PostAudience({
  audienceMembership,
  audienceAll,
  targets,
  className
}: {
  /** When given, also says which statuses it is for. */
  audienceMembership?: MembershipSelection
  audienceAll: boolean
  targets: NamedTarget[]
  className?: string
}) {
  const t = useTranslations("Posts")
  const capabilityLabel = useVoiceCapabilityLabel()
  const labels = audienceAll
    ? [{ label: t("allCsk"), description: undefined }]
    : targets.map(({ groupName, voiceCapability }) => ({
        label: voiceCapability ?? groupName,
        description: voiceCapability ? capabilityLabel(voiceCapability) : undefined
      }))
  if (labels.length === 0) return null
  return (
    <div role="group" aria-label={t("audienceLabel")} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {labels.map(({ label, description }, index) => (
        <Badge
          key={index}
          variant="outline"
          title={description}
          className="h-auto max-w-full bg-muted/40 py-0.5 font-normal whitespace-normal break-words"
        >
          {description ? (
            <>
              <span aria-hidden="true">{label}</span>
              <span className="sr-only">{description}</span>
            </>
          ) : (
            label
          )}
        </Badge>
      ))}
      {audienceMembership ? <AudienceMembership value={audienceMembership} compact /> : null}
    </div>
  )
}
