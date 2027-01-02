import { mentionLink } from "@csk-hub/shared/features/references"
import type { Editor } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { fromEditorDocument, referenceNode, toEditorDocument } from "./reference-document"
import { useLayoutEffect } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import {
  memberReferenceName,
  ReferencePicker,
  referenceHref,
  useReferenceNames,
  nodeReference,
  referenceKey,
  shortReferenceTitle,
  type ReferenceInput,
  type ReferenceTarget
} from "@/features/references"

export function EditorPicker({
  editor,
  input,
  onClose,
  onPicked
}: {
  editor: Editor
  input: ReferenceInput
  onClose: () => void
  onPicked: (target: ReferenceTarget, name: string, scope: string | null | undefined) => void
}) {
  const scope = sessionScope(useSession())
  const { from } = editor.state.selection
  const { left, bottom, top } = editor.view.coordsAtPos(from)
  const viewport = window.visualViewport
  const above = bottom + 220 > (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0)
  return (
    <ReferencePicker
      input={input}
      anchor={editor.view.dom}
      style={{
        position: "fixed",
        left: Math.max(4, Math.min(left, window.innerWidth - 292)),
        top: above ? undefined : bottom,
        bottom: above ? window.innerHeight - top : "auto"
      }}
      onClose={onClose}
      onSelect={({ id, name, username }) => {
        onPicked(
          { kind: input.kind, id },
          input.kind === "members" ? memberReferenceName({ name, username }) : name,
          scope
        )
        const href = input.kind === "members" ? mentionLink(id) : referenceHref(input.kind, id)
        editor
          .chain()
          .focus()
          .insertContentAt({ from: from - input.length, to: from }, [
            toEditorDocument(
              { type: "text", text: input.kind === "members" ? "@" : href, marks: [{ type: "link", attrs: { href } }] },
              window.location.origin
            ),
            { type: "text", text: " " }
          ])
          .unsetLink()
          .run()
        onClose()
      }}
    />
  )
}

const key = new PluginKey("reference-labels")

/** Picker labels are view-only, used until the permission-filtered lookup returns. */
export function EditorLabels({
  editor,
  targets,
  picked
}: {
  editor: Editor
  targets: ReferenceTarget[]
  picked: { scope: string | null | undefined; names: ReadonlyMap<string, string> }
}) {
  const names = useReferenceNames(targets)
  const scope = sessionScope(useSession())
  const t = useTranslations("References")
  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    editor.registerPlugin(
      new Plugin({
        key,
        props: {
          decorations({ doc }) {
            const labels: Decoration[] = []
            doc.descendants((node, pos) => {
              if (node.type.name !== referenceNode) return
              const target = nodeReference(fromEditorDocument(node.toJSON()), window.location.origin)
              if (!target) return
              const key = referenceKey(target)
              const name = names.has(key)
                ? names.get(key)
                : scope && picked.scope === scope
                  ? picked.names.get(key)
                  : undefined
              if (target.kind === "members") {
                if (name !== undefined) {
                  labels.push(
                    Decoration.node(
                      pos,
                      pos + node.nodeSize,
                      {},
                      { referenceLabel: { "data-mention": name ?? t("unknown") } }
                    )
                  )
                }
              } else {
                labels.push(
                  Decoration.node(
                    pos,
                    pos + node.nodeSize,
                    {},
                    {
                      referenceLabel: {
                        "data-reference-title": name ? shortReferenceTitle(name) : t(target.kind),
                        ...(name ? { title: name } : {})
                      }
                    }
                  )
                )
              }
            })
            return DecorationSet.create(doc, labels)
          }
        }
      })
    )
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key)
    }
  }, [editor, names, picked, scope, t])
  return null
}
