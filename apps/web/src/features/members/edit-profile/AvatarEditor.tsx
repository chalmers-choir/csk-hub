import { removeAvatar, replaceAvatar } from "@csk-hub/api-client"
import { MAX_AVATAR_BASE64_LENGTH } from "@csk-hub/shared/shared/avatar-image"
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Camera, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { reloadSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { FieldError } from "@/shared/ui/base/field"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { memberProfileQuery } from "../queries"
import { CropPicture } from "./CropPicture"

const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"]
const MAX_PICTURE_BYTES = 20_000_000

/** Choosing, cropping and removing the member's own picture. */
export function AvatarEditor({ memberId }: { memberId: string }) {
  const t = useTranslations("MemberProfiles")
  const client = useQueryClient()
  const {
    data: { profile }
  } = useSuspenseQuery(memberProfileQuery(memberId))

  const [source, setSource] = useState<ImageBitmap | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [loading, setLoading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)

  useEffect(() => () => source?.close(), [source])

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
  const failed = invalid || save.isError

  async function select(file: File) {
    setLoading(true)
    save.reset()
    setInvalid(false)
    setSource(null)
    try {
      if (!PICTURE_TYPES.includes(file.type) || file.size > MAX_PICTURE_BYTES) throw new Error()
      setSource(await createImageBitmap(file))
    } catch {
      setInvalid(true)
    } finally {
      setLoading(false)
    }
  }

  function savePicture(image: string | undefined) {
    if (image && image.length <= MAX_AVATAR_BASE64_LENGTH) save.mutate(image)
    else setInvalid(true)
  }

  function cancel() {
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
        accept={PICTURE_TYPES.join(",")}
        aria-label={t("choosePicture")}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) void select(file)
        }}
      />
      {!source && failed ? <FieldError className="mt-2">{t("pictureFailed")}</FieldError> : null}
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
            <CropPicture
              source={source}
              saving={save.isPending}
              failed={failed}
              onSave={savePicture}
              onCancel={cancel}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
