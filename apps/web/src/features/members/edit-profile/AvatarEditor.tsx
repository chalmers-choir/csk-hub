import { AVATAR_SIZE, MAX_AVATAR_BASE64_LENGTH } from "@csk-hub/shared/shared/avatar-image"
import { replaceAvatar, removeAvatar } from "@csk-hub/api-client"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { useState, useRef, useEffect, type PointerEvent } from "react"
import { reloadSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { memberProfileQuery } from "../queries"

import { center, moveCrop, type Point } from "./crop"

export function AvatarEditor({ memberId }: { memberId: string }) {
  const t = useTranslations("MemberProfiles")
  const client = useQueryClient()
  const {
    data: { profile }
  } = useSuspenseQuery(memberProfileQuery(memberId))
  const [source, setSource] = useState<ImageBitmap | null>(null)
  const [crop, setCrop] = useState(center)
  const [invalid, setInvalid] = useState(false)
  const [loading, setLoading] = useState(false)
  const pointers = useRef(new Map<number, Point>())
  const [moving, setMoving] = useState(false)
  function track(e: PointerEvent<HTMLCanvasElement>) {
    if (!source || save.isPending) return
    const active = pointers.current
    if (e.type === "pointerdown") {
      if (active.size >= 2 || e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setMoving(true)
    } else if (!active.has(e.pointerId)) return
    const bounds = e.currentTarget.getBoundingClientRect()
    const before = [...active.values()]
    active.set(e.pointerId, {
      x: (e.clientX - bounds.left) / bounds.width,
      y: (e.clientY - bounds.top) / bounds.height
    })
    const after = [...active.values()]
    if (before.length === after.length) setCrop((previous) => moveCrop(source, previous, before, after))
  }
  function release(e: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(e.pointerId)
    if (!pointers.current.size) setMoving(false)
  }
  const preview = useRef<HTMLCanvasElement>(null)
  useEffect(() => () => source?.close(), [source])
  useEffect(() => {
    if (!source) return
    const side = Math.min(source.width, source.height) / crop.zoom
    const ctx = preview.current?.getContext("2d")
    ctx?.clearRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    ctx?.drawImage(
      source,
      ((source.width - side) * crop.horizontal) / 100,
      ((source.height - side) * crop.vertical) / 100,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE
    )
  }, [source, crop])
  const save = useMutation({
    mutationFn: async (image: string | null) => {
      const result = image ? await replaceAvatar({ body: { image } }) : await removeAvatar()
      if (result.response?.status !== 204) throw new Error()
    },
    onSuccess: async () => {
      setSource(null)
      await Promise.all([reloadSession(client), client.invalidateQueries()])
    }
  })
  async function select(file: File) {
    pointers.current.clear()
    setMoving(false)
    setLoading(true)
    save.reset()
    setInvalid(false)
    setSource(null)
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20000000) throw new Error()
      const bitmap = await createImageBitmap(file)
      setCrop(center)
      setSource(bitmap)
    } catch {
      setInvalid(true)
    } finally {
      setLoading(false)
    }
  }
  return (
    <Card>
      <CardContent>
        <fieldset className="grid gap-4" disabled={save.isPending || loading}>
          <legend className="mb-3 font-heading text-lg font-semibold">{t("picture")}</legend>
          {source ? (
            <div className="relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-full">
              <canvas
                className="block size-full touch-none cursor-grab select-none active:cursor-grabbing"
                onPointerDown={track}
                onPointerMove={track}
                onPointerCancel={release}
                onPointerUp={release}
                onLostPointerCapture={release}
                width={AVATAR_SIZE}
                height={AVATAR_SIZE}
                ref={preview}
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
          ) : (
            <MemberAvatar name={profile.name} image={profile.image} large />
          )}
          <input
            type="file"
            hidden={!!source}
            className="w-full text-sm file:mr-3 file:rounded-full file:bg-muted file:px-4 file:py-3"
            accept="image/jpeg,image/png,image/webp"
            aria-label={t("choosePicture")}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void select(file)
            }}
          />
          {source ? (
            <>
              <p className="text-center text-sm text-muted-foreground md:hidden">{t("cropHint")}</p>
              <details className="grid gap-3">
                <summary className="cursor-pointer text-sm font-medium">{t("adjustCrop")}</summary>
                {(["zoom", "horizontal", "vertical"] as const).map((axis) => (
                  <label key={axis} className="grid gap-1 text-sm">
                    {t(axis)}
                    <input
                      type="range"
                      min={axis === "zoom" ? 1 : 0}
                      max={axis === "zoom" ? 4 : 100}
                      step={axis === "zoom" ? 0.01 : 1}
                      value={crop[axis]}
                      onChange={(e) => setCrop({ ...crop, [axis]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </details>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  onClick={() => {
                    const data = preview.current?.toDataURL("image/png").split(",")[1]
                    if (data && data.length <= MAX_AVATAR_BASE64_LENGTH) save.mutate(data)
                    else setInvalid(true)
                  }}
                >
                  {t("savePicture")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSource(null)
                    save.reset()
                  }}
                >
                  {t("cancelPicture")}
                </Button>
              </div>
            </>
          ) : profile.image ? (
            <Button variant="outline" onClick={() => save.mutate(null)}>
              {t("removePicture")}
            </Button>
          ) : null}
          {invalid || save.isError ? <p role="alert">{t("pictureFailed")}</p> : null}
        </fieldset>
      </CardContent>
    </Card>
  )
}
