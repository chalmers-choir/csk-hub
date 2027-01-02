import { memberId } from "@csk-hub/shared/features/references"
import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useEffect, useId, useState, type CSSProperties } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { directoryQuery } from "@/features/members/queries"

export type Candidate = { id: string; name: string; username?: string | null }

export function mentionQuery(beforeCaret: string) {
  return /(?:^|\s)@([^\s@]{0,80})$/u.exec(beforeCaret)?.[1]
}

export function MentionPicker({
  query,
  anchor,
  participants,
  onSelect,
  onClose,
  style
}: {
  query: string
  anchor: HTMLElement
  participants?: Candidate[]
  onSelect: (candidate: Candidate) => void
  onClose: () => void
  style?: CSSProperties
}) {
  const t = useTranslations("References")
  const id = useId()
  const [settled] = useDebouncedValue(query, { wait: 150 })
  const directory = useInfiniteQuery({
    ...directoryQuery({ page: 1, query: settled }),
    enabled: !participants && settled === query
  })
  const found: Candidate[] = participants
    ? participants.filter(({ name }) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    : query === settled
      ? (directory.data?.pages[0]?.items ?? [])
      : []
  const options = found.filter(({ id }) => memberId.safeParse(id).success).slice(0, 6)
  const [index, setIndex] = useState(0)
  const active = index < options.length ? index : 0
  useEffect(() => {
    const selected = options[active]
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.shiftKey) return
      if (event.key === "Escape") onClose()
      else if (!selected) return
      else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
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
  }, [anchor, active, id, options, onSelect, onClose])
  if (!options.length) return null
  return (
    <div
      className="absolute bottom-full left-0 z-50 mb-1 w-72 max-w-full rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
      style={style}
    >
      <div role="listbox" id={id} aria-label={t("mention")} className="max-h-40 overflow-y-auto">
        {options.map((candidate, i) => (
          <button
            type="button"
            key={candidate.id}
            id={id + i}
            role="option"
            aria-selected={i === active}
            tabIndex={-1}
            className="block min-h-11 w-full truncate rounded px-3 text-left hover:bg-muted aria-selected:bg-accent aria-selected:text-accent-foreground"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(candidate)}
          >
            {candidate.name}
            {candidate.username ? " · " + candidate.username : null}
          </button>
        ))}
      </div>
      {!participants ? <p className="px-3 py-1 text-xs text-muted-foreground">{t("audience")}</p> : null}
    </div>
  )
}
