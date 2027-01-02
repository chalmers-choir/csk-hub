import { Node } from "@tiptap/core"
import { Plugin } from "@tiptap/pm/state"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Decoration, EditorView } from "@tiptap/pm/view"
import { nodeReference } from "@/features/references"
import { fromEditorDocument, referenceNode, toEditorDocument } from "./reference-document"

function deleteAdjacentReference(view: EditorView, direction: -1 | 1) {
  if (!view.editable || view.composing) return false
  const { empty, $from } = view.state.selection
  const adjacent = direction < 0 ? $from.nodeBefore : $from.nodeAfter
  if (!empty || adjacent?.type.name !== referenceNode) return false
  const from = direction < 0 ? $from.pos - adjacent.nodeSize : $from.pos
  view.dispatch(view.state.tr.delete(from, from + adjacent.nodeSize).scrollIntoView())
  return true
}

export const AtomicReferences = Node.create({
  name: referenceNode,
  group: "inline",
  inline: true,
  atom: true,
  priority: 1000,
  addAttributes: () => ({ text: { default: "" }, link: { default: null } }),
  renderHTML: ({ node }) => ["a", { href: node.attrs.link.href }, node.attrs.text],
  renderText: ({ node }) => node.attrs.text,
  addNodeView() {
    return ({ node, decorations }) => {
      const dom = document.createElement("a")
      dom.contentEditable = "false"
      dom.dataset.editorReference = ""
      function render(current: ProseMirrorNode, labels: readonly Decoration[]) {
        const target = nodeReference(fromEditorDocument(current.toJSON()), globalThis.location?.origin ?? "")
        // Decorations contain only labels resolved for the current viewer. Never serialize them into content.
        const attrs = labels.find((label) => label.spec.referenceLabel)?.spec.referenceLabel ?? {}
        const mention = attrs["data-mention"]
        const title = attrs["data-reference-title"]
        dom.removeAttribute("data-mention")
        dom.removeAttribute("data-reference-title")
        dom.removeAttribute("title")
        if (mention !== undefined) dom.setAttribute("data-mention", mention)
        if (title !== undefined) dom.setAttribute("data-reference-title", title)
        if (attrs.title) dom.title = attrs.title
        dom.textContent =
          target?.kind === "members" && mention !== undefined ? `@${mention}` : (title ?? current.attrs.text)
      }
      render(node, decorations)
      return {
        dom,
        update(current, labels) {
          if (current.type.name !== referenceNode) return false
          render(current, labels)
          return true
        },
        ignoreMutation: () => true
      }
    }
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () => deleteAdjacentReference(this.editor.view, -1),
      Delete: () => deleteAdjacentReference(this.editor.view, 1)
    }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            beforeinput(view, event) {
              if (!event.cancelable || event.isComposing) return false
              const direction =
                event.inputType === "deleteContentBackward" ? -1 : event.inputType === "deleteContentForward" ? 1 : null
              if (direction === null || !deleteAdjacentReference(view, direction)) return false
              event.preventDefault()
              return true
            }
          }
        },
        appendTransaction(transactions, _oldState, state) {
          if (!transactions.some((transaction) => transaction.docChanged)) return null
          const origin = globalThis.location?.origin ?? ""
          const tr = state.tr
          state.doc.descendants((node, pos) => {
            if (!node.isText || !node.marks.some(({ type }) => type.name === "link")) return
            const converted = toEditorDocument(node.toJSON(), origin)
            if (converted.type !== referenceNode) return
            tr.replaceWith(
              tr.mapping.map(pos),
              tr.mapping.map(pos + node.nodeSize),
              state.schema.nodeFromJSON(converted)
            )
          })
          return tr.docChanged ? tr : null
        }
      })
    ]
  }
})
