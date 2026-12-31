import { EVENT_STATUSES, EVENT_TYPES } from "@csk-hub/shared/features/events/model"
import { useNavigate } from "@tanstack/react-router"
import { ListFilter } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Switch } from "@/shared/ui/base/switch"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import { CalendarPeriodToggle } from "../../calendar/CalendarPeriodToggle"
import type { EventListFilters } from "../../queries"

/** Filters live in the address, so a filtered list can be linked and reloaded. */
function filterSearch({ when, scope, status, type }: EventListFilters) {
  return {
    when: when === "past" ? ("past" as const) : undefined,
    scope: scope === "all" ? ("all" as const) : undefined,
    status,
    type
  }
}

export function EventFilters({ filters, canSeeAll }: { filters: EventListFilters; canSeeAll: boolean }) {
  const t = useTranslations("Events.list")
  const types = useTranslations("Events.types")
  const statuses = useTranslations("Events.statuses")
  const navigate = useNavigate()

  const apply = (next: Partial<EventListFilters>) => {
    void navigate({ to: ".", search: filterSearch({ ...filters, ...next }), replace: true })
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <CalendarPeriodToggle
        previous={filters.when === "past"}
        onChange={(previous) => apply({ when: previous ? "past" : "upcoming" })}
      />
      <div className="flex flex-wrap items-center gap-2">
        {canSeeAll ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium" htmlFor="show-all-events">
            {t("allEvents")}
            <Switch
              id="show-all-events"
              aria-label={t("allEvents")}
              checked={filters.scope === "all"}
              onCheckedChange={(checked) => apply({ scope: checked ? "all" : "mine" })}
            />
          </label>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant={filters.status || filters.type ? "default" : "outline"}
                size="icon-sm"
                aria-label={t("filters")}
                title={t("filters")}
              >
                <ListFilter aria-hidden="true" />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={filters.status ?? ""}
              onValueChange={(status) => apply({ status: (status || undefined) as EventListFilters["status"] })}
            >
              <DropdownMenuLabel>{t("status")}</DropdownMenuLabel>
              <DropdownMenuRadioItem value="" closeOnClick>
                {t("anyStatus")}
              </DropdownMenuRadioItem>
              {EVENT_STATUSES.map((status) => (
                <DropdownMenuRadioItem key={status} value={status} closeOnClick>
                  {statuses(status)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={filters.type ?? ""}
              onValueChange={(type) => apply({ type: (type || undefined) as EventListFilters["type"] })}
            >
              <DropdownMenuLabel>{t("type")}</DropdownMenuLabel>
              <DropdownMenuRadioItem value="" closeOnClick>
                {t("anyType")}
              </DropdownMenuRadioItem>
              {EVENT_TYPES.map((type) => (
                <DropdownMenuRadioItem key={type} value={type} closeOnClick>
                  {types(type)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
