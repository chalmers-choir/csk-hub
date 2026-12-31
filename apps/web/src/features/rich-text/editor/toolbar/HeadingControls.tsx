import type { DocumentSchema } from "@csk-hub/shared/features/rich-text/document"
import type { Editor } from "@tiptap/react"
import { Heading1Icon, Heading2Icon, Heading3Icon, Heading4Icon, Heading5Icon, Heading6Icon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ToolbarGroup, ToolbarToggle } from "./ToolbarButtons"
import type { Formatting } from "./use-formatting"

const headingIcons = [Heading1Icon, Heading2Icon, Heading3Icon, Heading4Icon, Heading5Icon, Heading6Icon]

export function HeadingControls({
  editor,
  schema,
  formatting
}: {
  editor: Editor
  schema: DocumentSchema
  formatting: Formatting
}) {
  const t = useTranslations("RichText.editor")
  if (schema.headingLevels.length === 0) return null

  return (
    <ToolbarGroup>
      {schema.headingLevels.map((level) => {
        const Icon = headingIcons[level - 1] ?? Heading1Icon
        return (
          <ToolbarToggle
            key={level}
            label={t("heading", { level })}
            pressed={formatting.headingLevel === level}
            onPressed={() => editor.chain().focus().toggleHeading({ level }).run()}
          >
            <Icon />
          </ToolbarToggle>
        )
      })}
    </ToolbarGroup>
  )
}
