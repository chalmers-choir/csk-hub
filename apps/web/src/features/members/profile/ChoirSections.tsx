import type { MemberProfile } from "@csk-hub/api-client"
import { singerLabel } from "@csk-hub/shared/core/org-structure"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { choirColor } from "@/shared/ui/choir-colors"

export function ChoirSections({ choirs }: Pick<MemberProfile, "choirs">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const sections = choirs.flatMap(({ label, section }) =>
    section
      ? [
          {
            id: section.groupId,
            name: section.voice && label.name ? singerLabel(label.name, section.voice) : groupLabel(section.label),
            color: choirColor(label.name)
          }
        ]
      : []
  )
  return (
    <section aria-labelledby="choir-sections-title">
      <h2 id="choir-sections-title" className="mb-3 font-heading text-lg font-semibold">
        {t("singsIn")}
      </h2>
      {sections.length ? (
        <ul className="flex flex-wrap gap-2">
          {sections.map(({ id, name, color }) => (
            <li key={id} className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium">
              {color ? (
                <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
              ) : null}
              {name}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("noCurrentSection")}</p>
      )}
    </section>
  )
}
