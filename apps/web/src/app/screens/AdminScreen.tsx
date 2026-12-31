import { app } from "@csk-hub/shared/core/config/app"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, type LinkOptions, useRouteContext } from "@tanstack/react-router"
import { Bell, CalendarRange, Contact, KeyRound, Landmark, Mic, Music, Settings2, User, Users } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { adminOverviewQuery } from "@/features/org-structure/queries"
import { Badge } from "@/shared/ui/base/badge"
import { Card, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"

type AdminResource = {
  to: NonNullable<LinkOptions["to"]>
  title: string
  description: string
  icon: typeof User
  attention?: string
}

type AdminSection = { id: string; title: string; resources: AdminResource[] }

function AdminResourceCard({ resource }: { resource: AdminResource }) {
  const ResourceIcon = resource.icon
  return (
    <Link to={resource.to} className="group focus-visible:outline-none">
      <Card className="h-full transition-colors group-hover:bg-muted/50 dark:group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring">
        <CardHeader className="flex flex-row items-center gap-4">
          <ResourceIcon className="size-12 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {resource.title}
              {resource.attention ? <Badge variant="secondary">{resource.attention}</Badge> : null}
            </CardTitle>
            <CardDescription>{resource.description}</CardDescription>
          </div>
        </CardHeader>
      </Card>
    </Link>
  )
}

function AdminSections({
  sections,
  busy,
  children
}: {
  sections: AdminSection[]
  busy?: boolean
  children: (resource: AdminResource) => ReactNode
}) {
  return (
    <div className="flex flex-col gap-8" aria-busy={busy}>
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`admin-${section.id}`} className="flex flex-col gap-4">
          <h2 id={`admin-${section.id}`} className="font-heading text-lg font-semibold">
            {section.title}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{section.resources.map(children)}</div>
        </section>
      ))}
    </div>
  )
}

function useAdminSections(): AdminSection[] {
  const t = useTranslations("Admin")
  const { fullAdmin } = useRouteContext({ from: "/_app/admin" })
  const rehearsal: AdminResource = {
    to: "/admin/rehearsals",
    title: t("rehearsalSchedule"),
    description: t("rehearsalScheduleDescription"),
    icon: CalendarRange
  }
  if (!fullAdmin) return [{ id: "hub", title: app.name, resources: [rehearsal] }]
  return [
    {
      id: "organisation",
      title: t("sections.organisation"),
      resources: [
        { to: "/admin/users", title: t("members"), description: t("membersDescription"), icon: User },
        { to: "/admin/board", title: t("board"), description: t("boardDescription"), icon: Landmark },
        { to: "/admin/choirs", title: t("choirs"), description: t("choirsDescription"), icon: Music },
        {
          to: "/admin/choir-positions",
          title: t("choirPositions"),
          description: t("choirPositionsDescription"),
          icon: Contact
        },
        { to: "/admin/committees", title: t("committees"), description: t("committeesDescription"), icon: Users },
        { to: "/admin/gig-groups", title: t("gigGroups"), description: t("gigGroupsDescription"), icon: Mic }
      ]
    },
    {
      id: "hub",
      title: app.name,
      resources: [
        rehearsal,
        { to: "/admin/events", title: t("eventSettings"), description: t("eventSettingsDescription"), icon: Settings2 }
      ]
    },
    {
      id: "advanced",
      title: t("sections.advanced"),
      resources: [
        {
          to: "/admin/oidc-clients",
          title: t("oidcClients"),
          description: t("oidcClientsDescription"),
          icon: KeyRound
        },
        {
          to: "/admin/notifications",
          title: t("notifications"),
          description: t("notificationsDescription"),
          icon: Bell
        }
      ]
    }
  ]
}

function AdminResourcesSkeleton({ sections }: { sections: AdminSection[] }) {
  return (
    <AdminSections sections={sections} busy>
      {(resource) => (
        <Card key={resource.to} className="h-full">
          <CardHeader className="flex flex-row items-center gap-4">
            <Skeleton className="size-12 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-4 w-full max-w-56" />
            </div>
          </CardHeader>
        </Card>
      )}
    </AdminSections>
  )
}

function AdminResources({ sections }: { sections: AdminSection[] }) {
  const { attention } = useSuspenseQuery(adminOverviewQuery).data
  const t = useTranslations("Admin.attention")
  const counts: Partial<Record<string, string>> = attention
    ? {
        "/admin/choirs": attention.unplaced > 0 ? t("unplaced", { count: attention.unplaced }) : undefined,
        "/admin/board": attention.board > 0 ? t("vacant", { count: attention.board }) : undefined,
        "/admin/choir-positions":
          attention.choirPositions > 0 ? t("vacant", { count: attention.choirPositions }) : undefined,
        "/admin/committees": attention.committees > 0 ? t("missing", { count: attention.committees }) : undefined
      }
    : {}
  return (
    <AdminSections sections={sections}>
      {(resource) => <AdminResourceCard key={resource.to} resource={{ ...resource, attention: counts[resource.to] }} />}
    </AdminSections>
  )
}

export function AdminScreen() {
  const t = useTranslations("Admin")
  const sections = useAdminSections()
  const { fullAdmin } = useRouteContext({ from: "/_app/admin" })
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        {fullAdmin ? <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p> : null}
      </div>
      {fullAdmin ? (
        <AdminResources sections={sections} />
      ) : (
        <AdminSections sections={sections}>
          {(resource) => <AdminResourceCard key={resource.to} resource={resource} />}
        </AdminSections>
      )}
    </main>
  )
}

export function AdminScreenSkeleton() {
  const t = useTranslations("Admin")
  const sections = useAdminSections()
  const { fullAdmin } = useRouteContext({ from: "/_app/admin" })
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        {fullAdmin ? <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p> : null}
      </div>
      <AdminResourcesSkeleton sections={sections} />
    </main>
  )
}
