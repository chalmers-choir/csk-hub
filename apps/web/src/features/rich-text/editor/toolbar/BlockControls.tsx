import type { DocumentSchema } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { ListIcon, ListOrderedIcon, QuoteIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ToolbarGroup, ToolbarToggle } from "./ToolbarButtons"
import type { Formatting } from "./use-formatting"

/** Lists and quotes. */
export function BlockControls({
  editor,
  schema,
  formatting
}: {
  editor: Editor
  schema: DocumentSchema
  formatting: Formatting
}) {
  const t = useTranslations("RichText.editor")
  const nodes = schema.nodeTypes
  if (!nodes.has("bulletList") && !nodes.has("orderedList") && !nodes.has("blockquote")) return null

  return (
    <ToolbarGroup>
      {nodes.has("bulletList") ? (
        <ToolbarToggle
          label={t("bulletList")}
          pressed={formatting.bulletList}
          onPressed={() => editor.chain().focus().toggleBulletList().run()}
        >
          <ListIcon />
        </ToolbarToggle>
      ) : null}
      {nodes.has("orderedList") ? (
        <ToolbarToggle
          label={t("orderedList")}
          pressed={formatting.orderedList}
          onPressed={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrderedIcon />
        </ToolbarToggle>
      ) : null}
      {nodes.has("blockquote") ? (
        <ToolbarToggle
          label={t("quote")}
          pressed={formatting.blockquote}
          onPressed={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <QuoteIcon />
        </ToolbarToggle>
      ) : null}
    </ToolbarGroup>
  )
}
