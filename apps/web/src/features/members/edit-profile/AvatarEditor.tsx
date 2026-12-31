import { AVATAR_SIZE, MAX_AVATAR_BASE64_LENGTH } from "@csk-hub/shared/shared/avatar-image"
import { replaceAvatar, removeAvatar } from "@csk-hub/api-client"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Camera, Trash2 } from "lucide-react"
import { useState, useRef, useEffect, type PointerEvent } from "react"
import { reloadSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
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
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  useEffect(() => () => source?.close(), [source])
  useEffect(() => {
    if (!source) return
    const side = Math.min(source.width, source.height) / crop.zoom
    const ctx = preview?.getContext("2d")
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
  }, [source, crop, preview])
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
  function cancel() {
    pointers.current.clear()
    setMoving(false)
    setSource(null)
    setInvalid(false)
    save.reset()
  }

  return (
    <div className="pb-3">
      <div className="flex items-center gap-3">
        <MemberAvatar name={profile.name} image={profile.image} className="size-16" />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-base font-semibold wrap-break-word">{profile.name}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              ref={chooseButton}
              type="button"
              variant="outline"
              size="sm"
              disabled={save.isPending || loading}
              onClick={() => fileInput.current?.click()}
            >
              <Camera aria-hidden="true" />
              {t("choosePicture")}
            </Button>
            {profile.image ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive"
                aria-label={t("removePicture")}
                title={t("removePicture")}
                disabled={save.isPending || loading}
                onClick={() => save.mutate(null)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        aria-label={t("choosePicture")}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void select(file)
        }}
      />
      {!source && (invalid || save.isError) ? (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {t("pictureFailed")}
        </p>
      ) : null}
      <Dialog
        open={source !== null}
        onOpenChange={(open) => {
          if (!open && !save.isPending) cancel()
        }}
      >
        <DialogContent
          showCloseButton={false}
          finalFocus={chooseButton}
          className="max-h-[85dvh] gap-4 overflow-y-auto sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle>{t("picture")}</DialogTitle>
            <DialogDescription>{t("cropHint")}</DialogDescription>
          </DialogHeader>
          {source ? (
            <fieldset className="grid gap-3" disabled={save.isPending}>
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
                  ref={setPreview}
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
                  onChange={(e) => setCrop({ ...crop, zoom: Number(e.target.value) })}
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
                      onChange={(e) => setCrop({ ...crop, [axis]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </details>
              {invalid || save.isError ? (
                <p className="text-sm text-destructive" role="alert">
                  {t("pictureFailed")}
                </p>
              ) : null}
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button type="button" variant="outline" onClick={cancel}>
                  {t("cancelPicture")}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const data = preview?.toDataURL("image/png").split(",")[1]
                    if (data && data.length <= MAX_AVATAR_BASE64_LENGTH) save.mutate(data)
                    else setInvalid(true)
                  }}
                >
                  {t("savePicture")}
                </Button>
              </div>
            </fieldset>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
