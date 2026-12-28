import { Link } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"

export function BackToHome() {
  const t = useTranslations("Navigation")
  return (
    <Link
      to="/"
      className="flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" aria-hidden="true" />
      {t("backToHome")}
    </Link>
  )
}
