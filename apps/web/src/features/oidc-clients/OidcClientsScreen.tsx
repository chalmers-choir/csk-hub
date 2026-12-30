import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { OidcClients } from "./OidcClients"
import { oidcClientsQuery } from "./queries"

export function OidcClientsScreen() {
  const {
    data: { items, resources, discoveryUrl }
  } = useSuspenseQuery(oidcClientsQuery)
  const t = useTranslations("OidcClients")
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6">
      <PageBreadcrumb />
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      <OidcClients clients={items} resources={resources} />
      <details className="min-w-0 border-t pt-4 text-sm text-muted-foreground">
        <summary className="cursor-pointer">{t("discoveryUrl")}</summary>
        <code className="break-all">{discoveryUrl}</code>
      </details>
    </main>
  )
}

export function OidcClientsScreenSkeleton() {
  const t = useTranslations("OidcClients")
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6" aria-busy="true">
      <PageBreadcrumb />
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <Skeleton className="h-5 w-full max-w-sm" />
      <Skeleton className="h-32 w-full" />
    </main>
  )
}
