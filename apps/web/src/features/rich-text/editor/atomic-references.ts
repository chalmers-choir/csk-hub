import { Extension } from "@tiptap/core"
import type { Node } from "@tiptap/pm/model"
import { Plugin, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Mapping } from "@tiptap/pm/transform"
import type { EditorView } from "@tiptap/pm/view"
import { nodeReference } from "@/features/references"

type Range = { from: number; to: number }

function referencesIn(doc: Node, from: number, to: number): Range[] {
  const found: Range[] = []
  if (from >= to) return found
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !nodeReference(node.toJSON(), globalThis.location?.origin ?? "")) return
    if (pos < to && pos + node.nodeSize > from) found.push({ from: pos, to: pos + node.nodeSize })
  })
  return found
}

function deletionRange(state: EditorState, direction: -1 | 1): Range | undefined {
  const { from, to, empty } = state.selection
  const start = empty && direction < 0 ? Math.max(0, from - 1) : from
  const end = empty && direction > 0 ? Math.min(state.doc.content.size, to + 1) : to
  const references = referencesIn(state.doc, start, end)
  if (!references.length) return undefined
  return {
    from: Math.min(from, ...references.map((reference) => reference.from)),
    to: Math.max(to, ...references.map((reference) => reference.to))
  }
}

function deleteReference(view: EditorView, direction: -1 | 1) {
  if (!view.editable || view.composing) return false
  const range = deletionRange(view.state, direction)
  if (!range) return false
  view.dispatch(view.state.tr.delete(range.from, range.to).setStoredMarks(null).scrollIntoView())
  return true
}

/**
 * Some mobile keyboards perform a native deletion even when there is no cancellable
 * beforeinput event. Inspect the deleted interval in its *old* document, before a
 * partially erased URL can stop being recognizable as a reference.
 */
function repairNativeDeletion(transactions: readonly Transaction[], state: EditorState) {
  const remaining: Range[] = []
  transactions.forEach((transaction, index) => {
    if (!transaction.docChanged) return
    transaction.mapping.maps.forEach((map, step) => {
      map.forEach((oldFrom, oldTo, newFrom, newTo) => {
        if (oldFrom >= oldTo || newFrom !== newTo) return
        const references = referencesIn(transaction.docs[step], oldFrom, oldTo)
        if (!references.length) return
        const mapping = new Mapping()
        mapping.appendMapping(transaction.mapping.slice(step))
        for (const next of transactions.slice(index + 1)) mapping.appendMapping(next.mapping)

        for (const reference of references) {
          if (oldFrom <= reference.from && oldTo >= reference.to) continue
          const from = mapping.map(reference.from, 1)
          const to = mapping.map(reference.to, -1)
          if (from < to) remaining.push({ from, to })
        }
      })
    })
  })
  if (!remaining.length) return null
  const tr = state.tr
  // All ranges refer to the final document; deleting right to left keeps their offsets valid.
  const merged: Range[] = []
  for (const range of remaining.sort((a, b) => a.from - b.from)) {
    const preceding = merged.at(-1)
    if (preceding && preceding.to >= range.from) preceding.to = Math.max(preceding.to, range.to)
    else merged.push(range)
  }
  for (const { from, to } of merged.reverse()) tr.delete(from, to)
  return tr.setStoredMarks(null).scrollIntoView()
}

/** Keep canonical links in the document, but delete their displayed reference as one entity. */
export const AtomicReferences = Extension.create({
  name: "atomicReferences",
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleKeyDown(view, event) {
            if (event.isComposing) return false
            return event.key === "Backspace"
              ? deleteReference(view, -1)
              : event.key === "Delete"
                ? deleteReference(view, 1)
                : false
          },
          handleDOMEvents: {
            beforeinput(view, event) {
              if (!event.cancelable || event.isComposing) return false
              const direction =
                event.inputType === "deleteContentBackward" ? -1 : event.inputType === "deleteContentForward" ? 1 : null
              if (direction === null || !deleteReference(view, direction)) return false
              event.preventDefault()
              return true
            }
          }
        },
        appendTransaction(transactions, _oldState, state) {
          return repairNativeDeletion(transactions, state)
        }
      })
    ]
  }
})
