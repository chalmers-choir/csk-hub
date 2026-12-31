import type { DocumentSchema } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { BoldIcon, ItalicIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { LinkControl } from "./LinkControl"
import { ToolbarGroup, ToolbarToggle } from "./ToolbarButtons"
import type { Formatting } from "./use-formatting"

/** Bold, italic and links. */
export function TextControls({
  editor,
  schema,
  formatting
}: {
  editor: Editor
  schema: DocumentSchema
  formatting: Formatting
}) {
  const t = useTranslations("RichText.editor")
  const marks = schema.markTypes
  if (!marks.has("bold") && !marks.has("italic") && !marks.has("link")) return null

  return (
    <ToolbarGroup>
      {marks.has("bold") ? (
        <ToolbarToggle
          label={t("bold")}
          pressed={formatting.bold}
          onPressed={() => editor.chain().focus().toggleBold().run()}
        >
          <BoldIcon />
        </ToolbarToggle>
      ) : null}
      {marks.has("italic") ? (
        <ToolbarToggle
          label={t("italic")}
          pressed={formatting.italic}
          onPressed={() => editor.chain().focus().toggleItalic().run()}
        >
          <ItalicIcon />
        </ToolbarToggle>
      ) : null}
      {marks.has("link") ? <LinkControl editor={editor} active={formatting.link} href={formatting.linkHref} /> : null}
    </ToolbarGroup>
  )
}
