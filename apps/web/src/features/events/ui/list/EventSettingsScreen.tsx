import { Link } from "@tanstack/react-router"
import { ChevronRight, ListChecks, MapPin } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { ContentPage } from "@/shared/layouts/content-page"
import { Card, CardContent } from "@/shared/ui/base/card"

export function EventSettingsScreen() {
  const t = useTranslations("Events.settings")
  const entries = [
    { to: "/admin/events/locations", icon: MapPin, title: t("locations"), description: t("locationsDescription") },
    {
      to: "/admin/events/absence-reasons",
      icon: ListChecks,
      title: t("absenceReasons"),
      description: t("absenceReasonsDescription")
    }
  ] as const
  return (
    <ContentPage>
      <PageBreadcrumb />
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Card className="gap-0 py-0">
        <CardContent className="divide-y px-0">
          {entries.map(({ to, icon: Icon, title, description }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-3 px-4 py-4 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{title}</p>
                <p className="text-sm text-muted-foreground">{description}</p>
              </div>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </CardContent>
      </Card>
    </ContentPage>
  )
}
