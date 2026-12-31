import type { DocumentSchema } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { useTranslations } from "@/core/i18n/translations"
import { BlockControls } from "./toolbar/BlockControls"
import { HeadingControls } from "./toolbar/HeadingControls"
import { InsertControls } from "./toolbar/InsertControls"
import { TableControls } from "./toolbar/TableControls"
import { TextControls } from "./toolbar/TextControls"
import { useFormatting } from "./toolbar/use-formatting"

/**
 * A feature the schema leaves out has no control. The controls ask the document schema rather than
 * the editor's: React can pause between the surface's check that the editor is alive and this
 * render, and Tiptap may destroy it in that pause.
 */
export function RichTextToolbar({
  editor,
  schema,
  controls
}: {
  editor: Editor
  schema: DocumentSchema
  controls: string
}) {
  const t = useTranslations("RichText.editor")
  const formatting = useFormatting(editor)

  return (
    <div
      role="toolbar"
      aria-label={t("formatting")}
      aria-controls={controls}
      className="flex shrink-0 flex-wrap items-center gap-1 rounded-t-md border border-b-0 border-input bg-muted/40 p-1"
    >
      <HeadingControls editor={editor} schema={schema} formatting={formatting} />
      <TextControls editor={editor} schema={schema} formatting={formatting} />
      <BlockControls editor={editor} schema={schema} formatting={formatting} />
      <InsertControls editor={editor} schema={schema} />
      {formatting.inTable ? <TableControls editor={editor} /> : null}
    </div>
  )
}
