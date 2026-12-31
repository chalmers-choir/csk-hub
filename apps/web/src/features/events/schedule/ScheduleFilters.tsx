import { Link, useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { SelectField } from "@/shared/forms/fields"
import { buttonVariants } from "@/shared/ui/base/button"
import type { ScheduleFilters as Filters } from "../../queries"

/** Filters live in the address, so a filtered schedule can be linked and reloaded. */
function filterSearch(filters: Filters) {
  return { when: filters.when === "past" ? ("past" as const) : undefined, choir: filters.choirGroupId }
}

export function ScheduleFilters({ filters, choirs }: { filters: Filters; choirs: { id: string; name: string }[] }) {
  const t = useTranslations("Events.schedule.list")
  const navigate = useNavigate()

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
      <nav aria-label={t("when")} className="flex gap-1">
        {(["upcoming", "past"] as const).map((when) => (
          <Link
            key={when}
            to="."
            search={filterSearch({ ...filters, when })}
            activeOptions={{ exact: true }}
            className={buttonVariants({ variant: filters.when === when ? "secondary" : "ghost", size: "sm" })}
          >
            {t(when)}
          </Link>
        ))}
      </nav>
      <div className="flex-1 sm:max-w-xs">
        <SelectField
          label={t("choir")}
          name="choir"
          value={filters.choirGroupId ?? ""}
          onValueChange={(choir) =>
            navigate({ to: ".", search: filterSearch({ ...filters, choirGroupId: choir || undefined }), replace: true })
          }
          options={[
            { value: "", label: t("allChoirs") },
            ...choirs.map(({ id, name }) => ({ value: id, label: name }))
          ]}
        />
      </div>
    </div>
  )
}
