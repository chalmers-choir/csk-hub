import type { Editor } from "@tiptap/react"
import { Trash2Icon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ToolbarAction, ToolbarGroup } from "./ToolbarButtons"

/** Changes to the table the caret is in. */
export function TableControls({ editor }: { editor: Editor }) {
  const t = useTranslations("RichText.editor")

  return (
    <ToolbarGroup>
      <ToolbarAction label={t("addRow")} onAction={() => editor.chain().focus().addRowAfter().run()}>
        {t("addRowShort")}
      </ToolbarAction>
      <ToolbarAction label={t("addColumn")} onAction={() => editor.chain().focus().addColumnAfter().run()}>
        {t("addColumnShort")}
      </ToolbarAction>
      <ToolbarAction label={t("deleteRow")} onAction={() => editor.chain().focus().deleteRow().run()}>
        {t("deleteRowShort")}
      </ToolbarAction>
      <ToolbarAction label={t("deleteColumn")} onAction={() => editor.chain().focus().deleteColumn().run()}>
        {t("deleteColumnShort")}
      </ToolbarAction>
      <ToolbarAction label={t("deleteTable")} onAction={() => editor.chain().focus().deleteTable().run()}>
        <Trash2Icon />
      </ToolbarAction>
    </ToolbarGroup>
  )
}
