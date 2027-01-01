import { positionCodeKey } from "@csk-hub/shared/core/org-structure"
import { Link } from "@tanstack/react-router"
import { Minus, Plus } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useAssociationStatusLabel } from "@/features/members/association-status"
import { lastDayOf, useShortDate } from "@/features/org-structure"
import { useGroupLabel } from "@/features/org-structure/group-label"
import type { Change } from "./queries"

type State = NonNullable<Change["after"]>

/** One changed record: whom it is about, what it said before and after, and who changed it. */
export function ChangeEntry({ change }: { change: Change }) {
  const t = useTranslations("ChangeLog")
  const format = useFormatter()
  const describe = useDescription(change.kind, change.command)
  const access = change.kind === "oidc-client" || change.kind === "api-resource"
  const rotation = change.command === "rotateClient"
  const { member, actingAs, before, after } = change
  const actor = change.actor?.name ?? t("erasedActor")
  return (
    <li className="flex flex-col gap-1 px-4 py-3 text-sm">
      {member ? (
        <Link
          to="/members/$memberId"
          params={{ memberId: member.id }}
          className="self-start font-medium hover:underline"
        >
          {member.name}
        </Link>
      ) : (
        <span className="font-medium">
          {access
            ? t(change.kind === "oidc-client" ? "client" : "resource", { name: after?.name ?? before?.name ?? "" })
            : t(change.kind === "account" ? "erasedAccount" : "group")}
        </span>
      )}
      {rotation ? <span>{t("secretRotated")}</span> : null}
      {change.command === "editClient" ? <span>{t("clientUpdated")}</span> : null}
      {before && !rotation ? (
        <del className="flex items-start gap-2 text-muted-foreground">
          <Minus className="mt-0.5 size-4 shrink-0" aria-label={t("before")} />
          <span className="min-w-0 wrap-anywhere">{describe(before)}</span>
        </del>
      ) : null}
      {after && !rotation ? (
        <ins className="flex items-start gap-2 no-underline">
          <Plus className="mt-0.5 size-4 shrink-0 text-primary" aria-label={t("after")} />
          <span className="min-w-0 wrap-anywhere">{describe(after)}</span>
        </ins>
      ) : null}
      <span className="text-xs text-muted-foreground">
        {actingAs ? t("byAs", { actor, user: actingAs.name }) : t("by", { actor })}
        {" · "}
        <time dateTime={change.at}>
          {format.dateTime(new Date(change.at), { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </span>
    </li>
  )
}

/** Puts what a record said in one line, such as "Ordförande · Styret 26/27 · 1 Jul 2026 – 30 Jun 2027". */
function useDescription(kind: Change["kind"], command: string) {
  const t = useTranslations("ChangeLog")
  const periods = useTranslations("OrgAdmin.memberHistory")
  const positions = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
  const statusLabel = useAssociationStatusLabel()
  const date = useShortDate()

  const period = ({ startDate, endDate }: State) => {
    if (!startDate) return null
    return endDate
      ? periods("range", { start: date(startDate), end: date(lastDayOf(endDate)) })
      : periods("since", { start: date(startDate) })
  }

  return (state: State) =>
    [
      kind === "account" && command === "eraseUser" ? t("accountErased") : null,
      state.roles
        ? t("roles", { roles: state.roles.map((role) => t(role === "admin" ? "roleAdmin" : "roleMember")).join(", ") })
        : null,
      kind === "account" && state.active !== undefined ? t(state.active ? "accountActive" : "accountInactive") : null,
      state.twoFactorEnabled !== undefined
        ? t(state.twoFactorEnabled ? "twoFactorEnabled" : "twoFactorDisabled")
        : null,
      state.clientType ? t(state.clientType === "login" ? "loginClient" : "serviceClient") : null,
      state.disabled !== undefined ? t(state.disabled ? "disabled" : "enabled") : null,
      kind === "oidc-client" || kind === "api-resource" ? state.name : null,
      state.identifier,
      state.clientType === "login" && state.redirectUrls
        ? t("redirects", { values: state.redirectUrls.join(", ") || t("none") })
        : null,
      state.scopes && state.clientType !== "service"
        ? t("scopes", { values: state.scopes.join(", ") || t("none") })
        : null,
      state.clientType === "login" && state.claimGroups
        ? t("claims", { values: state.claimGroups.join(", ") || t("none") })
        : null,
      state.clientType === "service" && state.clientCredentialsScopes
        ? t("serviceScopes", { values: state.clientCredentialsScopes.join(", ") || t("none") })
        : null,
      state.positionCode ? positions(positionCodeKey(state.positionCode)) : null,
      state.status ? t("associationStatus", { status: statusLabel(state.status) }) : null,
      state.group ? groupLabel(state.group) : null,
      state.voice ?? state.voiceFamily,
      period(state),
      kind !== "account" && state.active === false ? t("archived") : null
    ]
      .filter(Boolean)
      .join(" · ")
}
