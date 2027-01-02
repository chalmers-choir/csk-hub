import {
  documentReferences,
  referenceInput,
  referenceKey,
  type ReferenceInput,
  type ReferenceTarget
} from "@/features/references"
import { EditorPicker, EditorLabels } from "./EditorMentions"
import type { Editor } from "@tiptap/core"
import type { DocumentSchema, RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { Placeholder } from "@tiptap/extensions"
import { EditorContent, useEditor } from "@tiptap/react"
import { type RefObject, useId, useRef, useState } from "react"
import { cn } from "@/shared/utils"
import { RichTextProse } from "../prose"
import { AtomicReferences } from "./atomic-references"
import { fromEditorDocument, toEditorDocument } from "./reference-document"
import { editingAffordances } from "./editing-affordances"
import { RichTextToolbar } from "./RichTextToolbar"

type EditorProps = {
  schema: DocumentSchema
  name: string
  defaultValue?: RichTextDocument
  labelledBy: string
  placeholder: string
  /** Called with the document after every change, for a consumer that keeps a copy of its own. */
  onChange?: (document: RichTextDocument) => void
}

const FRAME = cn(
  "rounded-b-md border border-input bg-transparent shadow-xs transition-[color,box-shadow]",
  "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
  // Out of room, scroll the writing rather than the page.
  "md:min-h-0 md:overflow-y-auto"
)

/**
 * The writing surface for a document. The surrounding `<form>` posts plain FormData, so
 * the document travels in a hidden field as JSON, for the consumer's schema to parse back.
 */
export function RichTextEditor({ name, defaultValue, ...editor }: EditorProps) {
  const field = useRef<HTMLInputElement>(null)

  // No height of its own: the field above hands down whatever the viewport has left.
  return (
    <div className="flex flex-col md:min-h-0">
      <EditorSurface {...editor} defaultValue={defaultValue} field={field} />
      {/*
        The field the form submits the document under, uncontrolled so that writing to it
        costs no render. It carries the document from the first paint, so a submission
        that beats the editor's own mount still sends what the writer started from.
      */}
      <input ref={field} type="hidden" name={name} defaultValue={defaultValue ? JSON.stringify(defaultValue) : ""} />
    </div>
  )
}

function EditorSurface({
  schema,
  defaultValue,
  labelledBy,
  placeholder,
  onChange,
  field
}: Omit<EditorProps, "name"> & { field: RefObject<HTMLInputElement | null> }) {
  const editorId = useId()

  const [query, setQuery] = useState<ReferenceInput>()
  const origin = globalThis.location?.origin ?? ""
  const [targets, setTargets] = useState(() => documentReferences(defaultValue, origin))
  const [picked, setPicked] = useState<{ scope: string | null | undefined; names: Map<string, string> }>({
    scope: undefined,
    names: new Map()
  })
  function onPicked(target: ReferenceTarget, name: string, scope: string | null | undefined) {
    setPicked((previous) => ({
      scope,
      names: new Map(previous.scope === scope ? previous.names : []).set(referenceKey(target), name)
    }))
  }
  function changed({ editor }: { editor: Editor }) {
    const { empty, $from } = editor.state.selection
    const before = $from.parent.textBetween(0, $from.parentOffset, "", "\ufffc")
    const input = empty && schema.markTypes.has("link") ? referenceInput(before) : undefined
    const link = editor.schema.marks.link
    // A mention is an existing link, not a fresh @ trigger, even with the caret beyond it.
    setQuery(
      input && link && !editor.state.doc.rangeHasMark($from.pos - input.length, $from.pos, link) ? input : undefined
    )
  }
  const created = useEditor({
    onSelectionUpdate: changed,
    extensions: [
      ...schema.extensions,
      ...editingAffordances,
      ...(schema.markTypes.has("link") ? [AtomicReferences] : []),
      Placeholder.configure({ placeholder })
    ],
    content: defaultValue ? toEditorDocument(defaultValue, origin) : undefined,
    // Created in an effect rather than during render; the empty frame stands in until then.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id: editorId,
        role: "textbox",
        "aria-labelledby": labelledBy,
        "aria-multiline": "true",
        class: "min-h-56 px-3 py-2 focus-visible:outline-none"
      }
    },
    // Straight into the field the form reads, rather than through React state: the
    // document is not something this component renders, so making it state would
    // rerender the editor and its toolbar on every keystroke for nothing.
    onUpdate: ({ editor: current }) => {
      const document = fromEditorDocument(current.getJSON())
      const references = documentReferences(document, origin)
      setTargets((previous) =>
        previous.length === references.length &&
        previous.every((target, i) => referenceKey(target) === referenceKey(references[i]))
          ? previous
          : references
      )
      const written = field.current
      if (written) written.value = JSON.stringify(document)
      onChange?.(document)
    }
  })

  // Tiptap destroys an editor on a timer once its effects are cleaned up, and a render can
  // still be handed that instance before the swap to a fresh one reaches it. A destroyed
  // editor has no schema and no view, so it is treated as not there yet.
  const editor = created && !created.isDestroyed ? created : null

  return (
    <>
      {editor ? <RichTextToolbar editor={editor} schema={schema} controls={editorId} /> : null}
      <RichTextProse className={cn(FRAME, !editor && "min-h-56 rounded-t-none px-3 py-2")}>
        <EditorContent editor={editor} />
        {editor && targets.length > 0 ? <EditorLabels editor={editor} targets={targets} picked={picked} /> : null}
        {editor && query !== undefined ? (
          <EditorPicker editor={editor} input={query} onPicked={onPicked} onClose={() => setQuery(undefined)} />
        ) : null}
      </RichTextProse>
    </>
  )
}
