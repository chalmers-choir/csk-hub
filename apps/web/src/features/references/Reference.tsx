import { internalPage, mentionedMember, messageParts } from "@csk-hub/shared/features/references"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { referenceQuery } from "./queries"

function Member({ id, plain }: { id: string; plain?: boolean }) {
  const t = useTranslations("References")
  const { data, isError } = useQuery(referenceQuery(sessionScope(useSession()), "members", id))
  if (!data || isError) return t("unknown")
  const label = "@" + data.name
  return plain ? (
    label
  ) : (
    <Link className="font-semibold underline underline-offset-2" to="/members/$memberId" params={{ memberId: id }}>
      {label}
    </Link>
  )
}

function Page({
  page,
  children,
  card
}: {
  page: NonNullable<ReturnType<typeof internalPage>>
  children: ReactNode
  card: boolean
}) {
  const format = useFormatter()
  const types = useTranslations("Events.types")
  const statuses = useTranslations("Events.statuses")
  const { data, isError } = useQuery({
    ...referenceQuery(sessionScope(useSession()), page.kind, page.id),
    enabled: card
  })
  const item = !isError && card && data
  const label = item ? (
    <span className="my-1 block rounded-lg border border-current/30 px-3 py-2 text-left leading-snug">
      <strong className="block">{item.title}</strong>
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
  ) : (
    children
  )
  const className = item ? "block no-underline hover:opacity-80" : "underline underline-offset-2"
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

export function Reference({
  href,
  children,
  card = false,
  plain = false
}: {
  href: string
  children: ReactNode
  card?: boolean
  plain?: boolean
}) {
  const id = mentionedMember(href)
  if (id) return <Member id={id} plain={plain} />
  if (plain) return children
  const page = internalPage(href, globalThis.location?.origin ?? "")
  if (page)
    return (
      <Page page={page} card={card}>
        {children}
      </Page>
    )
  return (
    <a href={href} rel="noopener noreferrer nofollow" target="_blank" className="underline">
      {children}
    </a>
  )
}

export function MessageText({
  text,
  participants,
  plain
}: {
  text: string
  participants?: { id: string }[]
  plain?: boolean
}) {
  return messageParts(text).map((part, index) => {
    if (part.member) {
      if (participants && !participants.some(({ id }) => id === part.member)) return <UnknownMember key={index} />
      return <Member key={index} id={part.member} plain={plain} />
    }
    if (part.href && !plain)
      return (
        <Reference key={index} href={part.href} card>
          {part.text}
        </Reference>
      )
    return part.text
  })
}

function UnknownMember() {
  return useTranslations("References")("unknown")
}
