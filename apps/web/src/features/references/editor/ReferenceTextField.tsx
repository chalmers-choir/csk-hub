import { mentionToken } from "@csk-hub/shared/features/references"
import { Extension, Node, type Editor } from "@tiptap/core"
import { Placeholder, UndoRedo } from "@tiptap/extensions"
import { Plugin } from "@tiptap/pm/state"
import { Slice } from "@tiptap/pm/model"
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type NodeViewProps } from "@tiptap/react"
import { type Ref, useEffect, useImperativeHandle, useState } from "react"
import { ReferencePicker } from "../MentionPicker"
import { memberReferenceName, mentionLabel, useReferenceNames } from "../queries"
import { referenceInput, referenceHref, type ReferenceInput } from "../reference-input"
import { referenceKey, shortReferenceTitle, type ReferenceTarget } from "../labels"
import { sessionScope, useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"
import { referenceBody, referenceDocument } from "./reference-document"

const Document = Node.create({ name: "doc", topNode: true, content: "paragraph+" })
const Paragraph = Node.create({
  name: "paragraph",
  group: "block",
  content: "inline*",
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0]
})
const Text = Node.create({ name: "text", group: "inline" })

function ReferenceChip({ node }: NodeViewProps) {
  const { kind, id, label, scope: pickedScope } = node.attrs
  const target = { kind, id } as ReferenceTarget
  const scope = sessionScope(useSession())
  const names = useReferenceNames([target])
  const key = referenceKey(target)
  const pickedName = scope && pickedScope === scope ? label : undefined
  const name = names.has(key) ? names.get(key) : pickedName
  return (
    <NodeViewWrapper
      as="span"
      contentEditable={false}
      className="rounded-sm bg-accent/40 px-0.5 font-semibold text-accent-foreground"
      data-message-reference=""
    >
      <ReferenceName kind={target.kind} name={name} />
    </NodeViewWrapper>
  )
}

/** Nothing yet while the name loads, and null when there is none to show. */
function ReferenceName({ kind, name }: { kind: ReferenceTarget["kind"]; name: string | null | undefined }) {
  const t = useTranslations("References")
  if (name === undefined)
    return (
      <span className="inline-block h-3 w-20 max-w-full rounded bg-current/20 align-middle motion-safe:animate-pulse" />
    )
  if (kind === "members") return mentionLabel(name, t("unknown"))
  return name ? shortReferenceTitle(name) : t(kind)
}

const Reference = Node.create({
  name: "messageReference",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    kind: { default: null },
    id: { default: null },
    token: { default: "" },
    label: { default: null },
    scope: { default: null }
  }),
  renderHTML: ({ node }) => ["span", { "data-message-reference": "" }, node.attrs.token],
  renderText: ({ node }) => node.attrs.token,
  addNodeView: () => ReactNodeViewRenderer(ReferenceChip),
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { empty, $from } = this.editor.state.selection
        const node = $from.nodeBefore
        return empty && node?.type === this.type
          ? this.editor.commands.deleteRange({ from: $from.pos - node.nodeSize, to: $from.pos })
          : false
      },
      Delete: () => {
        const { empty, $from } = this.editor.state.selection
        const node = $from.nodeAfter
        return empty && node?.type === this.type
          ? this.editor.commands.deleteRange({ from: $from.pos, to: $from.pos + node.nodeSize })
          : false
      }
    }
  }
})

const PlainText = Extension.create<{ maxLength: number }>({
  name: "plainReferenceText",
  addOptions: () => ({ maxLength: 2000 }),
  addKeyboardShortcuts() {
    return { "Shift-Enter": () => this.editor.commands.splitBlock() }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        filterTransaction: (transaction) =>
          !transaction.docChanged || referenceBody(transaction.doc).length <= this.options.maxLength
      })
    ]
  }
})

export type ReferenceTextFieldHandle = {
  focus: () => void
  getBoundingClientRect: () => DOMRect | undefined
}

export function ReferenceTextField({
  ref,
  value,
  maxLength,
  onChange,
  onBlur,
  className,
  placeholder = "",
  disabled = false,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  sendOnEnter = false,
  showNotificationHint = true,
  exclude
}: {
  ref?: Ref<ReferenceTextFieldHandle>
  value: string
  maxLength: number
  onChange: (text: string) => void
  onBlur?: () => void
  className?: string
  placeholder?: string
  disabled?: boolean
  "aria-label": string
  "aria-describedby"?: string
  sendOnEnter?: boolean
  showNotificationHint?: boolean
  exclude?: ReferenceTarget
}) {
  const scope = sessionScope(useSession())
  const origin = globalThis.location?.origin ?? ""
  const [cursor, setCursor] = useState<ReferenceInput>()
  function track(editor: Editor) {
    const { empty, $from } = editor.state.selection
    setCursor(empty ? referenceInput($from.parent.textBetween(0, $from.parentOffset, "", "\ufffc")) : undefined)
  }
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      Document,
      Paragraph,
      Text,
      Reference,
      PlainText.configure({ maxLength }),
      UndoRedo,
      Placeholder.configure({ placeholder })
    ],
    content: referenceDocument(value, origin),
    editable: !disabled,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": ariaLabel,
        ...(ariaDescribedBy ? { "aria-describedby": ariaDescribedBy } : {}),
        "aria-required": "true",
        "aria-disabled": disabled ? "true" : "false",
        "aria-multiline": "true",
        class: cn(
          "min-h-16 w-full rounded-2xl border border-transparent bg-input/50 px-3 py-3 text-base whitespace-pre-wrap break-words outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 md:text-sm [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)] [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:pointer-events-none",
          className
        )
      },
      handleKeyDown(view, event) {
        if (
          sendOnEnter &&
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.isComposing &&
          !view.composing &&
          !window.matchMedia("(hover: none)").matches
        ) {
          if (referenceBody(view.state.doc).trim()) view.dom.closest("form")?.requestSubmit()
          return true
        }
        return false
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData("text/plain")
        if (!text) return true
        const transaction = view.state.tr
        const parsed = view.state.schema.nodeFromJSON(referenceDocument(text.replace(/\r\n?/g, "\n"), origin))
        // Keep adjacent text on the first/last line, and recognize pasted internal references as atoms.
        transaction.replaceSelection(new Slice(parsed.content, 1, 1))
        view.dispatch(transaction)
        return true
      },
      clipboardTextSerializer(slice) {
        return slice.content.textBetween(0, slice.content.size, "\n", (node) => String(node.attrs.token ?? ""))
      }
    },
    onBlur: () => {
      onBlur?.()
      setCursor(undefined)
    },
    onSelectionUpdate: ({ editor }) => track(editor),
    onUpdate: ({ editor }) => {
      onChange(referenceBody(editor.state.doc))
      track(editor)
    }
  })
  useImperativeHandle(
    ref,
    () => ({
      // The editor's own focus command waits a frame, which is too late for iOS to open the keyboard.
      focus: () => {
        if (editor && !editor.isDestroyed) editor.view.dom.focus()
      },
      getBoundingClientRect: () => (editor && !editor.isDestroyed ? editor.view.dom.getBoundingClientRect() : undefined)
    }),
    [editor]
  )
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    if (referenceBody(editor.state.doc) !== value)
      editor.commands.setContent(referenceDocument(value, origin), { emitUpdate: false })
    editor.setEditable(!disabled, false)
  }, [editor, value, origin, disabled])

  return (
    <div className="relative">
      <EditorContent editor={editor} />
      {editor && !editor.isDestroyed && cursor && !disabled ? (
        <ReferencePicker
          anchor={editor.view.dom}
          input={cursor}
          showNotificationHint={showNotificationHint}
          exclude={exclude}
          onClose={() => setCursor(undefined)}
          onSelect={({ id, name, username }) => {
            const { from } = editor.state.selection
            const token = cursor.kind === "members" ? mentionToken(id) : origin + referenceHref(cursor.kind, id)
            editor
              .chain()
              .focus()
              .insertContentAt({ from: from - cursor.length, to: from }, [
                {
                  type: "messageReference",
                  attrs: {
                    kind: cursor.kind,
                    id,
                    token,
                    label: cursor.kind === "members" ? memberReferenceName({ name, username }) : name,
                    scope
                  }
                },
                { type: "text", text: " " }
              ])
              .run()
            setCursor(undefined)
          }}
        />
      ) : null}
    </div>
  )
}
