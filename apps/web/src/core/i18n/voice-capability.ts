import { useTranslations } from "./translations"

export function useVoiceCapabilityLabel() {
  const t = useTranslations("Common")
  return (voice: string, group?: string | null) =>
    group ? t("canSingInGroup", { voice, group }) : t("canSing", { voice })
}
