import { yearLabel } from "@csk-hub/shared/core/org-structure"
import type { CommitteeOverview } from "@csk-hub/shared/features/org-structure/model"
import { yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { Link } from "@tanstack/react-router"
import { PlusIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"
import { committeeLink } from "../command-state"
import type { CommitteesRoster } from "../queries"
import { CreateOtherGroupDialog } from "./GroupNameDialogs"

type CommitteeListProps = {
  roster: CommitteesRoster
  selectedKey: string
  committeeName: (committee: CommitteeOverview) => string
  className?: string
}

/** The year's committees, then those that belong to no year and are active, or had members in a year that is over. */
export function CommitteeList({ className, ...props }: CommitteeListProps) {
  const t = useTranslations("OrgAdmin.committees")
  const { committees, year } = props.roster
  const annual = committees.filter(({ organisationYear }) => organisationYear !== null)
  const ongoing = committees.filter(({ organisationYear }) => organisationYear === null)

  return (
    <nav aria-label={t("title")} className={cn("flex flex-col gap-4 md:border-r md:pr-4", className)}>
      <CommitteeLinks {...props} heading={yearLabel(year)} committees={annual} />
      {ongoing.length > 0 ? <CommitteeLinks {...props} heading={t("ongoing")} committees={ongoing} /> : null}
      <CreateOtherGroupDialog
        trigger={
          <Button type="button" variant="ghost" size="sm" className="self-start">
            <PlusIcon aria-hidden="true" />
            {t("create")}
          </Button>
        }
      />
    </nav>
  )
}

function CommitteeLinks({
  heading,
  committees,
  roster: { year, today },
  selectedKey,
  committeeName
}: CommitteeListProps & { heading: string; committees: CommitteeOverview[] }) {
  const describeGaps = useDescribeGaps()
  const yearHasEnded = yearPhase(year, today) === "ended"

  return (
    <div>
      <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">{heading}</p>
      <ul>
        {committees.map((committee) => {
          const gaps = yearHasEnded ? "" : describeGaps(committee)
          return (
            <li key={committee.key}>
              <Link
                {...committeeLink(committee.key, year)}
                aria-current={committee.key === selectedKey ? "page" : undefined}
                className="flex flex-col rounded-xl px-3 py-2 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:aria-[current=page]:bg-muted md:aria-[current=page]:font-medium"
              >
                {committeeName(committee)}
                {gaps ? <span className="text-xs font-normal text-muted-foreground">{gaps}</span> : null}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The Positions, Voices and Choirs a committee still lacks. */
function useDescribeGaps() {
  const t = useTranslations("OrgAdmin.committees")

  return ({ gaps: { vacant, families, choirs } }: CommitteeOverview) => {
    const missing = [...families, ...choirs].map((name) => t("missing", { name }))
    return [...(vacant > 0 ? [t("vacant", { count: vacant })] : []), ...missing].join(", ")
  }
}
