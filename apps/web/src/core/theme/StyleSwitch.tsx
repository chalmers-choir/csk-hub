import { useTranslations } from "@/core/i18n/translations"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/base/select"
import { isStyle, styles } from "./styles"
import { useStyle } from "./theme"

export function StyleSwitch({ id, className }: { id?: string; className?: string }) {
  const t = useTranslations("AppearanceStyle")
  const { style, setStyle } = useStyle()

  return (
    <Select
      value={style}
      onValueChange={(value) => {
        if (isStyle(value)) setStyle(value)
      }}
    >
      <SelectTrigger id={id} aria-label={t("label")} className={className}>
        <SelectValue>{(value: string | null) => (isStyle(value) ? t(value) : t("modern"))}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {styles.map((value) => (
          <SelectItem key={value} value={value}>
            {t(value)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
