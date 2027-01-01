import { useTranslations } from "./translations"

export function useVoiceCapabilityLabel() {
  const t = useTranslations("Common")
  return (voice: string) => t("canSing", { voice })
}
