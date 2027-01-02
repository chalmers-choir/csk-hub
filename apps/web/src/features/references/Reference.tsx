import { internalMember, internalPage, messageParts } from "@csk-hub/shared/features/references"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { mentionLabel, referenceQuery, useMemberNames } from "./queries"
import { shortReferenceTitle } from "./labels"

/** A member's current name. One who is erased, deactivated or otherwise unavailable has none to show. */
export function MemberMention({ id, plain = false }: { id: string; plain?: boolean }) {
  const t = useTranslations("References")
  const name = useMemberNames([id]).get(id)
  const label = mentionLabel(name, t("unknown"))
  if (plain || !name) return label
  return (
    <Link className="font-semibold underline underline-offset-2" to="/members/$memberId" params={{ memberId: id }}>
      {label}
    </Link>
  )
}

function Page({
  page,
  children,
  card,
  showTitle
}: {
  page: NonNullable<ReturnType<typeof internalPage>>
  children: ReactNode
  card: boolean
  showTitle: boolean
}) {
  const format = useFormatter()
  const t = useTranslations("References")
  const types = useTranslations("Events.types")
  const statuses = useTranslations("Events.statuses")
  const scope = sessionScope(useSession())
  const { data, isError } = useQuery({
    ...referenceQuery(scope, page.kind, page.id),
    enabled: !!scope && (card || showTitle)
  })
  const item = !isError && data
  const label =
    card && item ? (
      <span className="my-1 block rounded-lg border border-current/30 px-3 py-2 text-left leading-snug">
        <strong className="block truncate" title={item.title}>
          {shortReferenceTitle(item.title)}
        </strong>
        <span className="text-xs">
          {"startsAt" in item
            ? [
                format.dateTime(new Date(item.startsAt), {
                  dateStyle: "medium",
                  timeStyle: item.allDay ? undefined : "short"
                }),
                types(item.type),
                statuses(item.status)
              ].join(" · ")
            : format.dateTime(new Date(item.publishedAt), { dateStyle: "medium" })}
        </span>
      </span>
    ) : showTitle && item ? (
      <span title={item.title}>{shortReferenceTitle(item.title)}</span>
    ) : (showTitle || card) && data === undefined && !isError ? (
      t(page.kind)
    ) : (
      children
    )
  const className = card && item ? "block text-inherit! no-underline! hover:opacity-80" : "underline underline-offset-2"
  return page.kind === "posts" ? (
    <Link className={className} to="/news/$postId" params={{ postId: page.id }}>
      {label}
    </Link>
  ) : (
    <Link className={className} to="/events/$eventId" params={{ eventId: page.id }}>
      {label}
    </Link>
  )
}

/**
 * A link that opens Posts and Events in Hub, as a card when asked for. One that the viewer can't see stays the
 * link somebody wrote, whether it is hidden or gone.
 */
export function Reference({
  href,
  children,
  card = false,
  showTitle = false
}: {
  href: string
  children: ReactNode
  card?: boolean
  showTitle?: boolean
}) {
  const page = internalPage(href, globalThis.location?.origin ?? "")
  if (page)
    return (
      <Page page={page} card={card} showTitle={showTitle}>
        {children}
      </Page>
    )
  const memberId = internalMember(href, globalThis.location?.origin ?? "")
  if (memberId)
    return (
      <Link className="underline underline-offset-2" to="/members/$memberId" params={{ memberId }}>
        {children}
      </Link>
    )
  return (
    <a href={href} rel="noopener noreferrer nofollow" target="_blank" className="underline">
      {children}
    </a>
  )
}

/** A title-only label for a preview that is itself a link. It never reveals a hidden title. */
export function PageReferenceLabel({ page }: { page: NonNullable<ReturnType<typeof internalPage>> }) {
  const t = useTranslations("References")
  const { data, isError } = useQuery(referenceQuery(sessionScope(useSession()), page.kind, page.id))
  return !isError && data ? shortReferenceTitle(data.title) : t(page.kind)
}

/** A Message with its mentions and links. Plain text suits a preview that is itself a link, and holds no IDs. */
export function MessageText({ text, plain = false }: { text: string; plain?: boolean }) {
  const t = useTranslations("References")
  return messageParts(text).map((part, index) => {
    if (part.member) return <MemberMention key={index} id={part.member} plain={plain} />
    if (!part.href) return part.text
    if (plain) {
      const page = internalPage(part.href, globalThis.location?.origin ?? "")
      return page ? (
        <PageReferenceLabel key={index} page={page} />
      ) : internalMember(part.href, globalThis.location?.origin ?? "") ? (
        t("members")
      ) : (
        part.text
      )
    }
    return (
      <Reference key={index} href={part.href} card>
        {part.text}
      </Reference>
    )
  })
}
