import { MAX_GROUP_MEMBER_IDS_PER_REQUEST } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useQuery } from "@tanstack/react-query"
import { LoaderCircle, PlusIcon, SearchIcon, XIcon } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import { recipientSearchQuery } from "./queries"

export type SelectedMember = {
  id: string
  name: string
  username?: string | null
  image?: string | null
  associationStatus?: string | null
}

export function MemberSelection({
  value,
  onChange,
  disabled = false,
  excludedIds = [],
  suggestions = []
}: {
  value: SelectedMember[]
  onChange: (members: SelectedMember[]) => void
  disabled?: boolean
  excludedIds?: string[]
  suggestions?: SelectedMember[]
}) {
  const t = useTranslations("Messages")
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLUListElement>(null)
  const query = text.trim().replace(/^@/, "").trim()
  const [settledQuery] = useDebouncedValue(query, { wait: 100 })
  const atLimit = value.length >= MAX_GROUP_MEMBER_IDS_PER_REQUEST
  const isSettled = query !== "" && query === settledQuery
  const search = useQuery({ ...recipientSearchQuery(query), enabled: isSettled && !disabled && !atLimit, retry: false })
  const isSearching = query !== "" && (!isSettled || search.isFetching || search.isPending)
  const found = query === "" ? suggestions : isSearching || search.isError ? [] : (search.data ?? [])
  const excluded = new Set([...excludedIds, ...value.map(({ id }) => id)])
  const members = found.filter(({ id }) => !excluded.has(id))
  const showingRecent = query === "" && members.length > 0

  function select(member: SelectedMember) {
    if (disabled || atLimit || excluded.has(member.id)) return
    onChange([...value, member])
    setText("")
    input.current?.focus()
  }

  return (
    <section className="flex min-h-0 flex-col gap-2" aria-label={t("recipients")}>
      {value.length ? (
        <ul className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" aria-label={t("selectedMembers")}>
          {value.map((member) => (
            <li
              key={member.id}
              className="max-w-full motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:fade-in motion-safe:duration-150"
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="max-w-full gap-1.5 pr-2 pl-1"
                disabled={disabled}
                aria-label={t("removeSelectedMember", { name: member.name })}
                onClick={() => {
                  onChange(value.filter(({ id }) => id !== member.id))
                  input.current?.focus()
                }}
              >
                <MemberAvatar name={member.name} image={member.image ?? null} small />
                <span className="truncate">{member.name}</span>
                <XIcon className="size-3.5" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative flex items-center">
        <SearchIcon className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden="true" />
        <Input
          ref={input}
          type="search"
          className="h-10 pl-9"
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          value={text}
          maxLength={200}
          autoComplete="off"
          disabled={disabled || atLimit}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === "ArrowDown" || event.key === "Enter") {
              event.preventDefault()
              if (event.key === "Enter" && members.length === 1) select(members[0])
              else results.current?.querySelector<HTMLButtonElement>("button")?.focus()
            }
          }}
        />
      </div>
      {atLimit ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("errors.group-members-too-many")}
        </p>
      ) : isSearching ? (
        <div role="status" className="flex min-h-14 items-center gap-2 px-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {t("searching")}
        </div>
      ) : query !== "" && search.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-sm text-muted-foreground">
          <span role="alert">{t("searchFailed")}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void search.refetch()}>
            {t("retrySearch")}
          </Button>
        </div>
      ) : members.length ? (
        <div className="min-h-0">
          {showingRecent ? (
            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t("recentRecipients")}</p>
          ) : null}
          <ul
            ref={results}
            aria-label={t(showingRecent ? "recentRecipients" : "recipientResults")}
            className="max-h-[min(32dvh,14rem)] space-y-0.5 overflow-auto overscroll-contain"
          >
            {members.map((member, index) => (
              <li key={member.id} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-11 w-full justify-start gap-2.5 rounded-xl px-2 py-1.5 text-left"
                  disabled={disabled}
                  onClick={() => select(member)}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
                    event.preventDefault()
                    const next = index + (event.key === "ArrowDown" ? 1 : -1)
                    if (next < 0) input.current?.focus()
                    else results.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus()
                  }}
                >
                  <MemberAvatar
                    name={member.name}
                    image={member.image ?? null}
                    className="size-9 [&_[data-slot=avatar-fallback]]:text-sm"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{member.name}</span>
                    {member.username ? (
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {t("usernameHandle", { username: member.username })}
                      </span>
                    ) : null}
                  </span>
                  {"associationStatus" in member && member.associationStatus === "former" ? (
                    <AssociationStatusBadge status="former" />
                  ) : null}
                  <PlusIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p
          role="status"
          className="px-2 py-2 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
        >
          {query === "" ? (value.length ? t("addAnotherRecipient") : t("typeToSearch")) : t("noMembers")}
        </p>
      )}
    </section>
  )
}
