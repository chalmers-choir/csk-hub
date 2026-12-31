import { safeLinkHref } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { Link2Icon, UnlinkIcon } from "lucide-react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"
import { Toggle } from "@/shared/ui/base/toggle"

/** Links the selection, or changes or removes the link the caret is in. */
export function LinkControl({ editor, active, href }: { editor: Editor; active: boolean; href: string }) {
  const t = useTranslations("RichText.editor")
  const inputId = useId()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState("")

  function openChange(next: boolean) {
    if (next) setValue(href)
    setOpen(next)
  }

  function apply() {
    const safe = safeLinkHref(value)
    if (!safe) return

    editor.chain().focus().extendMarkRange("link").setLink({ href: safe }).run()
    setOpen(false)
  }

  function remove() {
    editor.chain().focus().extendMarkRange("link").unsetLink().run()
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger
        render={
          <Toggle
            type="button"
            size="sm"
            aria-label={t("link")}
            title={t("link")}
            pressed={active}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Link2Icon />
          </Toggle>
        }
      />
      <PopoverContent align="start" className="gap-3">
        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor={inputId}>
            {t("linkAddress")}
          </label>
          <Input
            id={inputId}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return
              event.preventDefault()
              apply()
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" onClick={apply} disabled={!safeLinkHref(value)}>
            {t("apply")}
          </Button>
          {active ? (
            <Button type="button" size="sm" variant="ghost" onClick={remove}>
              <UnlinkIcon />
              {t("removeLink")}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
