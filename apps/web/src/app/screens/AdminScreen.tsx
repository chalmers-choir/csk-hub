import { OFFICIAL_EVENT_TYPES } from "@csk-hub/shared/features/events/model"
import { useQuery } from "@tanstack/react-query"
import { Link, type LinkOptions, useRouteContext } from "@tanstack/react-router"
import {
  Bell,
  CalendarDays,
  CalendarRange,
  Contact,
  Gavel,
  History,
  KeyRound,
  Landmark,
  Mic,
  MicVocal,
  Music,
  Music2,
  Newspaper,
  PartyPopper,
  Settings2,
  TentTree,
  User,
  Users
} from "lucide-react"
import type { ReactNode } from "react"
import { canOpenAdminPage } from "@/core/api-client/capabilities"
import { OFFICIAL_EVENT_PAGES } from "@/core/navigation/official-event-pages"
import { useTranslations } from "@/core/i18n/translations"
import { adminOverviewQuery } from "@/features/org-structure/queries"
import { Reveal } from "@/shared/ui/Reveal"
import { Badge } from "@/shared/ui/base/badge"
import { Card, CardHeader, CardTitle } from "@/shared/ui/base/card"

type AdminResource = {
  to: NonNullable<LinkOptions["to"]>
  params?: { page: string }
  title: string
  icon: typeof User
  attention?: string
}

type AdminSection = { id: string; title: string; resources: AdminResource[] }

function AdminResourceCard({ resource }: { resource: AdminResource }) {
  const ResourceIcon = resource.icon
  return (
    <Link to={resource.to} params={resource.params} className="group focus-visible:outline-none">
      <Card
        size="sm"
        className="h-full transition-colors group-hover:bg-muted/50 dark:group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring"
      >
        <CardHeader className="flex flex-row items-center gap-3">
          <ResourceIcon className="size-8 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {resource.title}
              {resource.attention ? <Badge variant="secondary">{resource.attention}</Badge> : null}
            </CardTitle>
          </div>
        </CardHeader>
      </Card>
    </Link>
  )
}

function AdminSections({
  sections,
  children
}: {
  sections: AdminSection[]
  children: (resource: AdminResource) => ReactNode
}) {
  return (
    <div className="flex flex-col gap-8">
      {sections.map((section, order) => (
        <Reveal key={section.id} order={order}>
          <section aria-labelledby={`admin-${section.id}`} className="flex flex-col gap-4">
            <h2 id={`admin-${section.id}`} className="font-heading text-lg font-semibold">
              {section.title}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{section.resources.map(children)}</div>
          </section>
        </Reveal>
      ))}
    </div>
  )
}

const OFFICIAL_EVENT_ICONS = {
  Concert: Music2,
  Gig: MicVocal,
  Körmöte: Gavel,
  Social: PartyPopper,
  Rephelg: TentTree
}

function addressOf({ to, params }: AdminResource) {
  return params ? to.replace("$page", params.page) : to
}

function useAdminSections(): AdminSection[] {
  const t = useTranslations("Admin")
  const { adminPermissions } = useRouteContext({ from: "/_app/admin" })
  const rehearsal: AdminResource = {
    to: "/admin/rehearsals",
    title: t("rehearsalSchedule"),
    icon: CalendarRange
  }
  const routes = useTranslations("Navigation.routes")
  const officialEvents = OFFICIAL_EVENT_TYPES.filter((type) => type !== "Rehearsal").map((type) => ({
    to: "/admin/official-events/$page" as const,
    params: { page: OFFICIAL_EVENT_PAGES[type].page },
    title: routes(OFFICIAL_EVENT_PAGES[type].label),
    icon: OFFICIAL_EVENT_ICONS[type]
  }))
  const sections: AdminSection[] = [
    {
      id: "organisation",
      title: t("sections.organisation"),
      resources: [
        { to: "/admin/users", title: t("members"), icon: User },
        { to: "/admin/board", title: t("board"), icon: Landmark },
        { to: "/admin/choirs", title: t("choirs"), icon: Music },
        {
          to: "/admin/choir-positions",
          title: t("choirPositions"),
          icon: Contact
        },
        { to: "/admin/committees", title: t("committees"), icon: Users },
        { to: "/admin/gig-groups", title: t("gigGroups"), icon: Mic }
      ]
    },
    {
      id: "events",
      title: t("events"),
      resources: [
        ...officialEvents,
        rehearsal,
        { to: "/admin/all-events", title: t("allEvents"), icon: CalendarDays },
        { to: "/admin/events", title: t("eventSettings"), icon: Settings2 }
      ]
    },
    {
      id: "posts",
      title: t("sections.posts"),
      resources: [{ to: "/admin/all-posts", title: t("allPosts"), icon: Newspaper }]
    },
    {
      id: "advanced",
      title: t("sections.advanced"),
      resources: [
        {
          to: "/admin/oidc-clients",
          title: t("oidcClients"),
          icon: KeyRound
        },
        {
          to: "/admin/notifications",
          title: t("notifications"),
          icon: Bell
        },
        { to: "/admin/change-log", title: t("changeLog"), icon: History }
      ]
    }
  ]
  return sections
    .map((section) => ({
      ...section,
      resources: section.resources.filter((resource) => canOpenAdminPage(adminPermissions, addressOf(resource)))
    }))
    .filter(({ resources }) => resources.length > 0)
}

function AdminResources({ sections }: { sections: AdminSection[] }) {
  const { data } = useQuery(adminOverviewQuery)
  const attention = data?.attention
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
      {(resource) => (
        <AdminResourceCard key={resource.title} resource={{ ...resource, attention: counts[resource.to] }} />
      )}
    </AdminSections>
  )
}

export function AdminScreen() {
  const t = useTranslations("Admin")
  const sections = useAdminSections()
  const { adminPermissions } = useRouteContext({ from: "/_app/admin" })
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      {adminPermissions.manageOrganisation ? (
        <AdminResources sections={sections} />
      ) : (
        <AdminSections sections={sections}>
          {(resource) => <AdminResourceCard key={resource.title} resource={resource} />}
        </AdminSections>
      )}
    </main>
  )
}
