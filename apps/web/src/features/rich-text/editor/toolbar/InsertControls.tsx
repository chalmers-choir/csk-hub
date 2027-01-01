import type { DocumentSchema } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { PhotoControl } from "./PhotoControl"
import { MinusIcon, TableIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ToolbarAction, ToolbarGroup } from "./ToolbarButtons"

/** Tables and dividers. */
export function InsertControls({ editor, schema }: { editor: Editor; schema: DocumentSchema }) {
  const t = useTranslations("RichText.editor")
  const nodes = schema.nodeTypes
  if (!nodes.has("table") && !nodes.has("horizontalRule") && !nodes.has("photo")) return null

  return (
    <ToolbarGroup>
      {nodes.has("photo") ? <PhotoControl editor={editor} /> : null}
      {nodes.has("table") ? (
        <ToolbarAction
          label={t("table")}
          onAction={() => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()}
        >
          <TableIcon />
        </ToolbarAction>
      ) : null}
      {nodes.has("horizontalRule") ? (
        <ToolbarAction label={t("divider")} onAction={() => editor.chain().focus().setHorizontalRule().run()}>
          <MinusIcon />
        </ToolbarAction>
      ) : null}
    </ToolbarGroup>
  )
}
