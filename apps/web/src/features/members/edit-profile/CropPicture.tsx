import { AVATAR_SIZE } from "@csk-hub/shared/shared/avatar-image"
import { type PointerEvent, useEffect, useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { center, moveCrop, type Point } from "./crop"

/** The chosen picture in a circle, to drag, pinch or adjust with sliders. */
export function CropPicture({
  source,
  saving,
  failed,
  onSave,
  onCancel
}: {
  source: ImageBitmap
  saving: boolean
  failed: boolean
  /** Gets the cropped picture as a base64 PNG. */
  onSave: (image: string | undefined) => void
  onCancel: () => void
}) {
  const t = useTranslations("MemberProfiles")
  const [crop, setCrop] = useState(center)
  const [moving, setMoving] = useState(false)
  const pointers = useRef(new Map<number, Point>())
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const side = Math.min(source.width, source.height) / crop.zoom
    const left = ((source.width - side) * crop.horizontal) / 100
    const top = ((source.height - side) * crop.vertical) / 100

    const context = canvas.current?.getContext("2d")
    context?.clearRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    context?.drawImage(source, left, top, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  }, [source, crop])

  /** Follows one finger to drag the picture, or two to zoom it. */
  function track(event: PointerEvent<HTMLCanvasElement>) {
    if (saving) return
    const active = pointers.current

    if (event.type === "pointerdown") {
      if (active.size >= 2 || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setMoving(true)
    } else if (!active.has(event.pointerId)) return

    const bounds = event.currentTarget.getBoundingClientRect()
    const before = [...active.values()]
    active.set(event.pointerId, {
      x: (event.clientX - bounds.left) / bounds.width,
      y: (event.clientY - bounds.top) / bounds.height
    })
    const after = [...active.values()]

    if (before.length === after.length) setCrop((previous) => moveCrop(source, previous, before, after))
  }

  function release(event: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId)
    if (!pointers.current.size) setMoving(false)
  }

  return (
    <fieldset className="grid gap-3" disabled={saving}>
      <div className="relative mx-auto aspect-square w-full max-w-64 overflow-hidden rounded-full bg-muted">
        <canvas
          className="block size-full touch-none cursor-grab select-none active:cursor-grabbing"
          onPointerDown={track}
          onPointerMove={track}
          onPointerCancel={release}
          onPointerUp={release}
          onLostPointerCapture={release}
          width={AVATAR_SIZE}
          height={AVATAR_SIZE}
          ref={canvas}
          aria-label={t("picture")}
        />
        <svg
          viewBox="0 0 300 300"
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 size-full stroke-white/80 drop-shadow-sm transition-opacity duration-150 motion-reduce:transition-none ${moving ? "opacity-100" : "opacity-0"}`}
        >
          <path d="M100 0V300 M200 0V300 M0 100H300 M0 200H300" />
        </svg>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        {t("zoom")}
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          className="w-full accent-primary"
          value={crop.zoom}
          onChange={(event) => setCrop({ ...crop, zoom: Number(event.target.value) })}
        />
      </label>
      <details className="grid gap-2 text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t("adjustCrop")}</summary>
        {(["horizontal", "vertical"] as const).map((axis) => (
          <label key={axis} className="mt-2 grid gap-1 text-sm">
            {t(axis)}
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={crop[axis]}
              className="w-full accent-primary"
              onChange={(event) => setCrop({ ...crop, [axis]: Number(event.target.value) })}
            />
          </label>
        ))}
      </details>
      {failed ? <FieldError>{t("pictureFailed")}</FieldError> : null}
      <div className="flex justify-end gap-2 border-t pt-3">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancelPicture")}
        </Button>
        <Button type="button" onClick={() => onSave(canvas.current?.toDataURL("image/png").split(",")[1])}>
          {t("savePicture")}
        </Button>
      </div>
    </fieldset>
  )
}
