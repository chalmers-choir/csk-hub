import { internalMember, internalPage, messageParts } from "@csk-hub/shared/features/references"
import { useQuery } from "@tanstack/react-query"
import { Link, useLocation } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { referenceOrigin } from "@/core/navigation/reference-origin"
import { mentionLabel, referenceQuery, useMemberNames, useReferenceNames } from "./queries"
import {
  messageReferences,
  messageReferenceTarget,
  referenceKey,
  shortReferenceTitle,
  type ReferenceTarget
} from "./labels"

/** A member's current name. One who is erased, deactivated or otherwise unavailable has none to show. */
export function MemberMention({ id, plain = false }: { id: string; plain?: boolean }) {
  const t = useTranslations("References")
  const name = useMemberNames([id]).get(id)
  const label = mentionLabel(name, t("unknown"))
  if (plain || !name) return label
  return (
    <MemberReferenceLink id={id} className="font-semibold underline underline-offset-2">
      {label}
    </MemberReferenceLink>
  )
}

function MemberReferenceLink({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const origin = referenceOrigin(useLocation())
  return (
    <Link className={className} to="/members/$memberId" params={{ memberId: id }} state={origin}>
      {children}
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
  const origin = referenceOrigin(useLocation())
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
        <strong lang={"locale" in item ? item.locale : undefined} className="block truncate" title={item.title}>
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
      <span lang={"locale" in item ? item.locale : undefined} title={item.title}>
        {shortReferenceTitle(item.title)}
      </span>
    ) : (showTitle || card) && data === undefined && !isError ? (
      t(page.kind)
    ) : (
      children
    )
  const className = card && item ? "block text-inherit! no-underline! hover:opacity-80" : "underline underline-offset-2"
  return page.kind === "posts" ? (
    <Link className={className} to="/news/$postId" params={{ postId: page.id }} state={origin}>
      {label}
    </Link>
  ) : (
    <Link className={className} to="/events/$eventId" params={{ eventId: page.id }} state={origin}>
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
      <MemberReferenceLink id={memberId} className="underline underline-offset-2">
        {children}
      </MemberReferenceLink>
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
  return <ReferencedText text={text} mode={plain ? "plain" : "card"} />
}

/** Compact, permission-filtered references for plain-text discussion comments. */
export function InlineReferenceText({ text, self }: { text: string; self?: ReferenceTarget }) {
  return <ReferencedText text={text} mode="inline" self={self} />
}

function ReferencedText({
  text,
  mode,
  self
}: {
  text: string
  mode: "plain" | "card" | "inline"
  self?: ReferenceTarget
}) {
  const parts = messageParts(text)
  const targets = messageReferences(parts, globalThis.location?.origin ?? "")
  return targets.length ? (
    <ResolvedMessageText parts={parts} targets={targets} mode={mode} self={self} />
  ) : (
    <MessageParts parts={parts} mode={mode} self={self} />
  )
}

/** Keep a linked message coherent while its titles are resolving; plain messages never wait on this lookup. */
function ResolvedMessageText({
  parts,
  targets,
  mode,
  self
}: {
  parts: ReturnType<typeof messageParts>
  targets: ReferenceTarget[]
  mode: "plain" | "card" | "inline"
  self?: ReferenceTarget
}) {
  const t = useTranslations("References")
  const names = useReferenceNames(targets)
  if (targets.some((target) => !names.has(referenceKey(target)))) {
    const hasCard = mode === "card" && targets.some(({ kind }) => kind !== "members")
    return (
      <span
        data-message-references-loading=""
        role="status"
        aria-label={t("loading")}
        className={hasCard ? "block w-48 max-w-full space-y-1.5 py-1" : "inline-block w-32 max-w-full align-middle"}
      >
        <span className="block h-3.5 w-4/5 rounded bg-current/15 motion-safe:animate-pulse" />
        {hasCard ? <span className="block h-8 w-full rounded-lg bg-current/10 motion-safe:animate-pulse" /> : null}
      </span>
    )
  }
  return <MessageParts parts={parts} mode={mode} self={self} />
}

function MessageParts({
  parts,
  mode,
  self
}: {
  parts: ReturnType<typeof messageParts>
  mode: "plain" | "card" | "inline"
  self?: ReferenceTarget
}) {
  const t = useTranslations("References")
  return parts.map((part, index) => {
    if (part.member) return <MemberMention key={index} id={part.member} plain={mode === "plain"} />
    if (!part.href) return part.text
    if (mode === "plain") {
      const page = internalPage(part.href, globalThis.location?.origin ?? "")
      return page ? (
        <PageReferenceLabel key={index} page={page} />
      ) : internalMember(part.href, globalThis.location?.origin ?? "") ? (
        t("members")
      ) : (
        part.text
      )
    }
    if (mode === "inline") {
      const page = internalPage(part.href, globalThis.location?.origin ?? "")
      if (page && self?.kind === page.kind && self.id === page.id) return <PageReferenceLabel key={index} page={page} />
      return (
        <Reference key={index} href={part.href} showTitle={!!page}>
          {page ? t(page.kind) : part.text}
        </Reference>
      )
    }
    return (
      <Reference key={index} href={part.href} card>
        {part.text}
      </Reference>
    )
  })
}

/** A one-line inbox preview. Wait for the permission-filtered labels instead of showing raw tokens or a partial label. */
export function MessagePreview({ text }: { text: string }) {
  const t = useTranslations("References")
  const origin = globalThis.location?.origin ?? ""
  const parts = messageParts(text)
  const targets = messageReferences(parts, origin)
  const names = useReferenceNames(targets)
  if (targets.some((target) => !names.has(referenceKey(target)))) {
    return (
      <span
        data-slot="skeleton"
        data-inbox-preview-loading=""
        role="status"
        aria-label={t("loading")}
        className="inline-block h-3.5 w-3/5 rounded-md bg-muted align-middle motion-safe:animate-pulse"
      />
    )
  }

  return parts
    .map((part) => {
      const target = messageReferenceTarget(part, origin)
      if (target) {
        const name = names.get(referenceKey(target)) ?? null
        if (target.kind === "members") return mentionLabel(name, t("unknown"))
        return name ? shortReferenceTitle(name) : t(target.kind)
      }
      return part.href && internalMember(part.href, origin) ? t("members") : part.text
    })
    .join("")
}
