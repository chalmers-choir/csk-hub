import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/shared/utils"

/** Decorative: shown beside the member's visible name. Failed images fall back to initials. */
export function MemberAvatar({
  name,
  image,
  large = false,
  className,
  onAvailabilityChange,
  small = false,
  zoom = false
}: {
  name: string
  image: string | null
  className?: string
  onAvailabilityChange?: (loaded: boolean) => void
  large?: boolean
  /** Fits inline beside a line of text. */
  small?: boolean
  /** Keep the thumbnail visible until the full-resolution picture has loaded. */
  zoom?: boolean
}) {
  const parts = name.trim().split(/\s+/u).filter(Boolean)
  const initials = [parts[0]?.[0], parts.length > 1 ? parts.at(-1)?.[0] : undefined]
    .filter(Boolean)
    .join("")
    .toLocaleUpperCase()
  const source = image && avatarFileId(image, undefined, window.location.origin) ? image : null
  const src = source ? (large && !zoom ? source : `${source}?size=small`) : null
  const full = zoom ? source : null
  const fallback = (
    <span
      data-slot="avatar-fallback"
      className={cn(
        "flex size-full items-center justify-center rounded-full bg-primary/10 font-heading text-lg font-semibold text-foreground",
        large && "text-3xl",
        small && "text-[0.625rem]"
      )}
    >
      {initials || "?"}
    </span>
  )
  return (
    <span
      data-slot="avatar"
      data-size="default"
      aria-hidden="true"
      className={cn(
        "group/avatar relative flex size-14 shrink-0 rounded-full select-none",
        large && "size-24 sm:size-28",
        small && "size-6",
        className
      )}
    >
      {/* A version or size change must not inherit an earlier picture's load/error state. */}
      <AvatarPicture
        key={`${src ?? ""}:${full ?? ""}`}
        src={src}
        full={full}
        fallback={fallback}
        onAvailabilityChange={onAvailabilityChange}
      />
    </span>
  )
}

const imageClass = "aspect-square size-full rounded-full bg-muted object-cover"

function AvatarPicture({
  src,
  full,
  fallback,
  onAvailabilityChange
}: {
  src: string | null
  full: string | null
  fallback: ReactNode
  onAvailabilityChange?: (loaded: boolean) => void
}) {
  const [failed, setFailed] = useState(false)
  const [fullState, setFullState] = useState<"loading" | "loaded" | "failed">("loading")
  const thumbnail = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    const element = thumbnail.current
    onAvailabilityChange?.(Boolean(element?.complete && element.naturalWidth > 0))
  }, [onAvailabilityChange])

  return (
    <>
      {src && !failed ? (
        // Put the native image on screen immediately. A cached picture must not wait for React's load state
        // before it can paint; while a cold request is pending, keep a neutral background rather than initials.
        <img
          ref={thumbnail}
          data-slot="avatar-image"
          className={imageClass}
          src={src}
          alt=""
          decoding="sync"
          referrerPolicy="no-referrer"
          onLoad={() => onAvailabilityChange?.(true)}
          onError={() => {
            onAvailabilityChange?.(false)
            setFailed(true)
          }}
        />
      ) : (
        fallback
      )}
      {full && fullState !== "failed" ? (
        <img
          data-slot="avatar-image"
          data-avatar-full=""
          className={cn(
            "absolute inset-0 aspect-square size-full rounded-full object-cover transition-opacity duration-150 motion-reduce:transition-none",
            fullState === "loaded" ? "opacity-100" : "opacity-0"
          )}
          src={full}
          alt=""
          decoding="sync"
          referrerPolicy="no-referrer"
          onLoad={() => setFullState("loaded")}
          onError={() => setFullState("failed")}
        />
      ) : null}
    </>
  )
}
