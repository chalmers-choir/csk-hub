import { memberId } from "@csk-hub/shared/features/references"
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useEffect, useId, useState, type CSSProperties } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { sessionScope, useSession } from "@/core/auth/session"
import { pageCandidatesQuery } from "./picker-queries"
import { flattenCandidates, matchesReference, type ReferenceInput } from "./reference-input"
import { directoryQuery } from "@/features/members/queries"

export type Candidate = { id: string; name: string; username?: string | null }

export type ReferenceCandidate = Candidate & { date?: string }

export function ReferencePicker({
  input,
  anchor,
  participants,
  onSelect,
  onClose,
  style
}: {
  input: ReferenceInput
  anchor: HTMLElement
  participants?: Candidate[]
  onSelect: (candidate: ReferenceCandidate) => void
  onClose: () => void
  style?: CSSProperties
}) {
  const t = useTranslations("References")
  const format = useFormatter()
  const session = useSession()
  const { kind, query } = input
  const label = t(kind === "members" ? "mention" : kind === "posts" ? "linkPost" : "linkEvent")
  const id = useId()
  const [settled] = useDebouncedValue(query, { wait: 150 })
  const directory = useInfiniteQuery({
    ...directoryQuery({ page: 1, query: settled }),
    enabled: kind === "members" && !participants && settled === query
  })
  const pages = useInfiniteQuery({
    ...pageCandidatesQuery(
      kind === "posts" ? "posts" : "events",
      sessionScope(session),
      session?.user.role === "admin" ? "all" : "personal"
    ),
    enabled: kind !== "members" && !!session
  })
  const dateLabel = (date: string) => format.dateTime(new Date(date), { dateStyle: "medium" })
  const found: ReferenceCandidate[] =
    kind === "members"
      ? participants
        ? participants.filter(({ name, username }) => matchesReference(query, name, username ?? ""))
        : query === settled
          ? (directory.data?.pages.flatMap((page) => page.items) ?? [])
          : []
      : flattenCandidates(kind, pages.data?.pages ?? []).filter(({ name, date }) =>
          matchesReference(query, name, dateLabel(date), date.slice(0, 10))
        )
  const querySettled = query === settled
  const searchArchive = kind !== "members" && querySettled && Boolean(query.trim())
  const fetchPage = pages.fetchNextPage
  const loadPages = kind !== "members" && pages.hasNextPage && !pages.isFetching && !pages.isError
  // A search must reach older content, even when the first page has no matches.
  useEffect(() => {
    if (loadPages && querySettled && (searchArchive || !found.length)) void fetchPage()
  }, [loadPages, querySettled, searchArchive, found.length, fetchPage])
  const hasMore =
    kind === "members"
      ? !participants && query === settled && Boolean(directory.hasNextPage)
      : Boolean(pages.hasNextPage)
  const fetchMore = kind === "members" ? directory.fetchNextPage : fetchPage
  const fetchingMore = kind === "members" ? directory.isFetching : pages.isFetching
  function loadMore() {
    if (hasMore && !fetchingMore) void fetchMore()
  }
  const options = kind === "members" ? found.filter(({ id }) => memberId.safeParse(id).success) : found
  const [index, setIndex] = useState(0)
  const [previousQuery, setPreviousQuery] = useState(query)
  if (query !== previousQuery) {
    setPreviousQuery(query)
    setIndex(0)
  }
  const active = index < options.length ? index : 0
  useEffect(() => {
    const selected = options[active]
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.shiftKey) return
      if (event.key === "Escape") onClose()
      else if (!selected) return
      else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (event.key === "ArrowDown" && active === options.length - 1 && hasMore) {
          if (!fetchingMore) void fetchMore()
          event.preventDefault()
          event.stopPropagation()
          return
        }
        const next = (active + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length
        setIndex(next)
        document.getElementById(id + next)?.scrollIntoView({ block: "nearest" })
      } else if (event.key === "Enter") onSelect(selected)
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    if (selected) {
      anchor.setAttribute("aria-controls", id)
      anchor.setAttribute("aria-activedescendant", id + active)
      anchor.setAttribute("aria-autocomplete", "list")
    }
    anchor.addEventListener("keydown", keydown, true)
    anchor.addEventListener("blur", onClose)
    return () => {
      anchor.removeEventListener("keydown", keydown, true)
      anchor.removeEventListener("blur", onClose)
      anchor.removeAttribute("aria-controls")
      anchor.removeAttribute("aria-activedescendant")
      anchor.removeAttribute("aria-autocomplete")
    }
  }, [anchor, active, id, options, onSelect, onClose, hasMore, fetchMore, fetchingMore])
  const loading =
    kind === "members"
      ? !participants && (query !== settled || directory.isPending)
      : pages.isFetching || (searchArchive && loadPages)
  return (
    <div
      className="absolute bottom-full left-0 z-50 mb-1 w-72 max-w-full rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
      style={style}
    >
      <div
        role="listbox"
        id={id}
        aria-label={label}
        className="max-h-40 overflow-y-auto"
        onScroll={(event) => {
          const list = event.currentTarget
          if (list.scrollHeight - list.scrollTop - list.clientHeight < 44) loadMore()
        }}
      >
        {options.map((candidate, i) => (
          <button
            type="button"
            key={candidate.id}
            id={id + i}
            role="option"
            aria-selected={i === active}
            tabIndex={-1}
            className="block min-h-11 w-full rounded px-3 py-1 text-left hover:bg-muted aria-selected:bg-accent aria-selected:text-accent-foreground"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(candidate)}
          >
            <span className="block truncate">
              {candidate.name}
              {candidate.username ? ` · ${candidate.username}` : null}
            </span>
            {candidate.date ? <span className="block text-xs opacity-75">{dateLabel(candidate.date)}</span> : null}
          </button>
        ))}
      </div>
      {hasMore ? (
        <button
          type="button"
          className="w-full rounded px-3 py-2 text-left text-xs hover:bg-muted"
          onMouseDown={(event) => event.preventDefault()}
          onClick={loadMore}
        >
          {t("more")}
        </button>
      ) : null}
      {!options.length ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">{t(loading ? "loading" : "noResults")}</p>
      ) : null}
      {kind === "members" && !participants ? (
        <p className="px-3 py-1 text-xs text-muted-foreground">{t("audience")}</p>
      ) : null}
    </div>
  )
}
