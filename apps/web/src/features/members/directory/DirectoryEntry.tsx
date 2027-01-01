import type { DirectoryMember } from "@csk-hub/api-client"
import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { choirColor } from "@/shared/ui/choir-colors"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { AssociationStatusBadge } from "../association-status"

export type View = "roster" | "tiles"

export function DirectoryEntry({ member, view }: { member: DirectoryMember; view: View }) {
  const t = useTranslations("MemberProfiles")

  return (
    <Link
      to="/members/$memberId"
      params={{ memberId: member.id }}
      className={
        view === "roster"
          ? "group flex items-center gap-4 py-2 outline-offset-4 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
          : "group flex min-h-full flex-col items-start gap-3 rounded-xl border border-border p-3 outline-offset-4 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring sm:aspect-square sm:p-4"
      }
    >
      <DirectoryAvatar
        name={member.name}
        image={member.image}
        choirs={member.choirs.map((choir) => choir.name)}
        large={view === "tiles"}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-heading text-lg font-semibold wrap-break-word">{member.name}</h2>
          {member.associationStatus === "active" ? null : <AssociationStatusBadge status={member.associationStatus} />}
          <ul className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
            {member.choirs.map((choir) => (
              <li key={choir.id}>{choir.singsAs ?? choir.name}</li>
            ))}
          </ul>
        </div>
        {member.username ? (
          <p className="text-sm text-muted-foreground">{t("username", { username: member.username })}</p>
        ) : null}
      </div>
      {view === "roster" ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </Link>
  )
}

function DirectoryAvatar({
  name,
  image,
  choirs,
  large
}: {
  name: string
  image: string | null
  choirs: string[]
  large: boolean
}) {
  const choirColors = [...new Set(choirs)].map(choirColor).filter((color) => color !== undefined)

  return (
    <div className={large ? "self-center" : undefined}>
      <div className="rounded-full p-[3px]" style={{ background: choirRing(choirColors) }}>
        <div
          className={
            large
              ? "rounded-full bg-background p-1 [&_[data-slot=avatar]]:size-24 sm:[&_[data-slot=avatar]]:size-32"
              : "rounded-full bg-background p-0.5"
          }
        >
          <MemberAvatar name={name} image={image} large={large} />
        </div>
      </div>
    </div>
  )
}

/** A ring with an equal arc for each Choir. */
function choirRing(colors: string[]) {
  if (colors.length === 0) return undefined

  const arc = 100 / colors.length
  const arcs = colors.map((color, index) => `${color} ${index * arc}% ${(index + 1) * arc}%`)
  return `conic-gradient(${arcs.join(", ")})`
}
