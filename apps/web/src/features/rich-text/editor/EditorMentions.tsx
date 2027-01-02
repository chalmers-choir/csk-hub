import { mentionLink, mentionedMember } from "@csk-hub/shared/features/references"
import type { Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { useEffect } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { MentionPicker, useMemberNames } from "@/features/references"

export function EditorPicker({ editor, query, onClose }: { editor: Editor; query: string; onClose: () => void }) {
  const { from } = editor.state.selection
  const { left, bottom, top } = editor.view.coordsAtPos(from)
  const viewport = window.visualViewport
  const above = bottom + 220 > (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0)
  return (
    <MentionPicker
      query={query}
      anchor={editor.view.dom}
      style={{
        position: "fixed",
        left: Math.max(4, Math.min(left, window.innerWidth - 292)),
        top: above ? undefined : bottom,
        bottom: above ? window.innerHeight - top : "auto"
      }}
      onClose={onClose}
      onSelect={({ id }) => {
        editor
          .chain()
          .focus()
          .insertContentAt({ from: from - query.length - 1, to: from }, [
            { type: "text", text: "@", marks: [{ type: "link", attrs: { href: mentionLink(id) } }] },
            { type: "text", text: " " }
          ])
          .unsetLink()
          .run()
        onClose()
      }}
    />
  )
}

const key = new PluginKey("mention-labels")

/** Names belong only to the editor view. Copying or saving its document keeps just the profile link. */
export function EditorLabels({ editor, ids }: { editor: Editor; ids: string[] }) {
  const names = useMemberNames(ids)
  const t = useTranslations("References")
  useEffect(() => {
    if (editor.isDestroyed) return
    editor.registerPlugin(
      new Plugin({
        key,
        props: {
          decorations({ doc }) {
            const labels: Decoration[] = []
            doc.descendants((node, pos) => {
              const id = mentionedMember(node.marks.find((mark) => mark.type.name === "link")?.attrs.href)
              if (id)
                labels.push(
                  Decoration.inline(pos, pos + node.nodeSize, { "data-mention": names.get(id) ?? t("unknown") })
                )
            })
            return DecorationSet.create(doc, labels)
          }
        }
      })
    )
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key)
    }
  }, [editor, names, t])
  return null
}
