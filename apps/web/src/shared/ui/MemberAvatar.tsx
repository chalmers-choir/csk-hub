import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { Avatar, AvatarFallback, AvatarImage } from "./base/avatar"
import { cn } from "@/shared/utils"

/** Decorative: shown beside the member's visible name. Failed images fall back to initials. */
export function MemberAvatar({
  name,
  image,
  large = false,
  className,
  onAvailabilityChange,
  small = false
}: {
  name: string
  image: string | null
  className?: string
  onAvailabilityChange?: (loaded: boolean) => void
  large?: boolean
  /** Fits inline beside a line of text. */
  small?: boolean
}) {
  const parts = name.trim().split(/\s+/u).filter(Boolean)
  const initials = [parts[0]?.[0], parts.length > 1 ? parts.at(-1)?.[0] : undefined]
    .filter(Boolean)
    .join("")
    .toLocaleUpperCase()
  return (
    <Avatar className={cn("size-14", large && "size-24 sm:size-28", small && "size-6", className)} aria-hidden="true">
      {image && avatarFileId(image, undefined, window.location.origin) ? (
        <AvatarImage
          onLoadingStatusChange={(status) => onAvailabilityChange?.(status === "loaded")}
          key={image}
          src={large ? image : `${image}?size=small`}
          alt=""
          referrerPolicy="no-referrer"
        />
      ) : null}
      <AvatarFallback
        className={cn(
          "bg-primary/10 font-heading text-lg font-semibold text-foreground",
          large && "text-3xl",
          small && "text-[0.625rem]"
        )}
      >
        {initials || "?"}
      </AvatarFallback>
    </Avatar>
  )
}
