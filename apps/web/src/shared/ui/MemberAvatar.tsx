import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { useState } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "./base/avatar"
import { cn } from "@/shared/utils"

/** Decorative: shown beside the member's visible name. Failed images fall back to initials. */
export function MemberAvatar({
  name,
  image,
  large = false,
  className,
  onAvailabilityChange,
  small = false,
  immediate = false
}: {
  name: string
  image: string | null
  className?: string
  onAvailabilityChange?: (loaded: boolean) => void
  large?: boolean
  /** Fits inline beside a line of text. */
  small?: boolean
  /** The signed-in member's already-requested thumbnail can paint directly from the browser cache. */
  immediate?: boolean
}) {
  const parts = name.trim().split(/\s+/u).filter(Boolean)
  const initials = [parts[0]?.[0], parts.length > 1 ? parts.at(-1)?.[0] : undefined]
    .filter(Boolean)
    .join("")
    .toLocaleUpperCase()
  const sizeClass = cn("size-14", large && "size-24 sm:size-28", small && "size-6", className)
  const validImage = image && avatarFileId(image, undefined, window.location.origin)
  if (immediate && validImage && image) {
    const src = large ? image : `${image}?size=small`
    return <CachedAvatar key={src} src={src} initials={initials} className={sizeClass} />
  }
  return (
    <Avatar className={sizeClass} aria-hidden="true">
      {validImage && image ? (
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

/** Base UI normally waits for image-load state before showing its avatar. For our own cached
 * thumbnail use a native image immediately and show initials only on an actual load failure. */
function CachedAvatar({ src, initials, className }: { src: string; initials: string; className: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      data-slot="avatar"
      aria-hidden="true"
      className={cn("relative flex shrink-0 rounded-full bg-muted", className)}
    >
      {failed ? (
        <span className="flex size-full items-center justify-center rounded-full bg-primary/10 font-heading text-lg font-semibold">
          {initials || "?"}
        </span>
      ) : (
        <img
          data-slot="avatar-image"
          className="size-full rounded-full object-cover"
          src={src}
          alt=""
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}
