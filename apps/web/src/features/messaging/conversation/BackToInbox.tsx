import { Link } from "@tanstack/react-router"
import { ChevronLeftIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"
import { floatingClass } from "./layout-classes"

/** On phones, where the Conversation covers the inbox. */
export function BackToInbox() {
  const t = useTranslations("Messages")
  return (
    <Link
      to="/messages"
      aria-label={t("backToInbox")}
      title={t("backToInbox")}
      className={cn(floatingClass, "flex size-10 items-center justify-center text-muted-foreground md:hidden")}
    >
      <ChevronLeftIcon className="size-5" aria-hidden="true" />
    </Link>
  )
}
