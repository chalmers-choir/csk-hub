import { UsersRoundIcon } from "lucide-react"
import { useSession } from "@/core/auth/session"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { cn } from "@/shared/utils"

export function GroupAvatar({
  members,
  small = false
}: {
  members: { id: string; name: string; image: string | null }[]
  small?: boolean
}) {
  const ownId = useSession()?.user.id
  const others = members.filter(({ id }) => id !== ownId).slice(0, 2)
  if (!others.length)
    return (
      <span
        aria-hidden="true"
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-muted text-muted-foreground",
          small ? "size-8" : "size-24"
        )}
      >
        <UsersRoundIcon className={small ? "size-4" : "size-10"} />
      </span>
    )
  return (
    <span
      aria-hidden="true"
      className={cn("relative inline-flex shrink-0 items-end justify-center", small ? "h-8 w-9" : "h-24 w-28")}
    >
      {others.map(({ id, name, image }, index) => (
        <MemberAvatar
          key={id}
          name={name}
          image={image}
          small={small}
          className={cn(
            "absolute ring-2 ring-background",
            small ? "size-6" : "size-[4.5rem] [&_[data-slot=avatar-fallback]]:text-2xl",
            index === 0 ? "bottom-0 left-0 z-10" : "top-0 right-0"
          )}
        />
      ))}
    </span>
  )
}
