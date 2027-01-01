import { uploadContentPhoto } from "@csk-hub/api-client"
import { MAX_INLINE_PHOTO_BYTES, MAX_INLINE_PHOTOS, photoIds } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { ImagePlus, LoaderCircle } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ToolbarAction } from "./ToolbarButtons"

function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result.split(",")[1] ?? "") : reject())
    reader.readAsDataURL(file)
  })
}

export function PhotoControl({ editor }: { editor: Editor }) {
  const t = useTranslations("RichText.editor")
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function select(file: File) {
    if (pending) return
    setFailed(false)
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > MAX_INLINE_PHOTO_BYTES ||
      photoIds(editor.getJSON()).length >= MAX_INLINE_PHOTOS
    ) {
      setFailed(true)
      return
    }
    setPending(true)
    const form = input.current?.closest("form")
    const preventSubmit = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    form?.addEventListener("submit", preventSubmit, true)
    try {
      const result = await uploadContentPhoto({ body: { image: await readPhoto(file) } })
      if (!result.data || editor.isDestroyed) throw new Error()
      editor
        .chain()
        .focus()
        .insertContent({ type: "photo", attrs: { fileId: result.data.fileId, alt: "" } })
        .run()
    } catch {
      setFailed(true)
    } finally {
      form?.removeEventListener("submit", preventSubmit, true)
      setPending(false)
    }
  }

  return (
    <>
      <ToolbarAction
        label={t(pending ? "uploadingPhoto" : "photo")}
        onAction={() => {
          if (!pending) input.current?.click()
        }}
      >
        {pending ? <LoaderCircle className="animate-spin" /> : <ImagePlus />}
      </ToolbarAction>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        aria-label={t("photo")}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (file) void select(file)
        }}
      />
      {failed ? (
        <span role="alert" className="text-xs text-destructive">
          {t("photoError")}
        </span>
      ) : null}
    </>
  )
}
