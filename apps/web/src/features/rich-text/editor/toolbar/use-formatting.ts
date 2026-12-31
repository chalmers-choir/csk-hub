import { type Editor, useEditorState } from "@tiptap/react"

export type Formatting = ReturnType<typeof useFormatting>

/**
 * The formatting at the selection. The toolbar re-renders on every selection change; the selector
 * keeps that to what it shows.
 */
export function useFormatting(editor: Editor) {
  return useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      headingLevel: Number(current.getAttributes("heading").level ?? 0),
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      blockquote: current.isActive("blockquote"),
      link: current.isActive("link"),
      linkHref: String(current.getAttributes("link").href ?? ""),
      inTable: current.isActive("table")
    })
  })
}
