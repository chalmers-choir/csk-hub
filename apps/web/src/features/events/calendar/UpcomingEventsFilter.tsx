import type { EventType } from "@csk-hub/shared/features/events/model"
import { useNavigate } from "@tanstack/react-router"
import { ListFilter } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"

/** The type filter lives in the address, so a filtered list can be linked and reloaded. */
export function UpcomingEventsFilter({ type, types }: { type: EventType | undefined; types: EventType[] }) {
  const t = useTranslations("Events.calendar")
  const typeLabels = useTranslations("Events.types")
  const navigate = useNavigate()
  const options = [{ value: "", label: t("anyType") }, ...types.map((value) => ({ value, label: typeLabels(value) }))]

  const label = type ? `${t("filterLabel")}: ${typeLabels(type)}` : t("filterLabel")

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant={type ? "default" : "outline"} size="icon-sm" aria-label={label} title={label}>
            <ListFilter aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={type ?? ""}
          onValueChange={(next) =>
            navigate({
              to: ".",
              search: (prev) => ({ ...prev, type: (next || undefined) as EventType | undefined }),
              replace: true
            })
          }
        >
          {options.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value} closeOnClick>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
