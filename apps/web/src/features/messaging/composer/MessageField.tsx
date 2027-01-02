import { mentionToken } from "@csk-hub/shared/features/references"
import { MAX_MESSAGE_BODY_LENGTH } from "@csk-hub/shared/features/messaging/model/message-body"
import { type ComponentProps, useState } from "react"
import { flushSync } from "react-dom"
import {
  ReferencePicker,
  referenceInput,
  referenceHref,
  referenceKey,
  shortReferenceTitle,
  type Candidate,
  type ReferenceInput
} from "@/features/references"
import { Textarea } from "@/shared/ui/base/textarea"
import { mentionText } from "./mention-text"

export function MessageField({
  participants,
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> & {
  participants: Candidate[]
  value: string
  onChange: (text: string) => void
}) {
  const [cursor, setCursor] = useState<{ anchor: HTMLTextAreaElement; end: number; input: ReferenceInput }>()
  const [pageTitles, setPageTitles] = useState(() => new Map<string, string>())
  if (!value && pageTitles.size) setPageTitles(new Map())
  const origin = globalThis.location?.origin ?? ""
  const { display, slice, edit } = mentionText(value, participants, pageTitles, origin)
  function track(anchor: HTMLTextAreaElement, model = value) {
    const end = anchor.selectionEnd
    const input = referenceInput(anchor.value.slice(0, end))
    const start = end - (input?.length ?? 0)
    const current = mentionText(model, participants, pageTitles, origin)
    // A displayed mention is already a token; moving the caret to it should not open the picker.
    setCursor(
      input && anchor.selectionStart === end && current.slice(start, end) === current.display.slice(start, end)
        ? { anchor, end, input }
        : undefined
    )
  }
  return (
    <div className="relative">
      <Textarea
        {...props}
        value={display}
        onChange={(event) => {
          const next = edit(event.target.value)
          if (next.length <= MAX_MESSAGE_BODY_LENGTH) onChange(next)
          track(event.target, next)
        }}
        onSelect={(event) => track(event.currentTarget)}
      />
      {cursor && value ? (
        <ReferencePicker
          anchor={cursor.anchor}
          participants={participants}
          input={cursor.input}
          onClose={() => setCursor(undefined)}
          onSelect={({ id, name }) => {
            const start = cursor.end - cursor.input.length
            const insertion =
              cursor.input.kind === "members"
                ? mentionToken(id)
                : `${window.location.origin}${referenceHref(cursor.input.kind, id)}`
            const next = `${slice(0, start)}${insertion} ${slice(cursor.end, display.length)}`
            if (next.length > MAX_MESSAGE_BODY_LENGTH) return
            // The caret can only move once the name is in the field, and must move before anything more is typed.
            flushSync(() => {
              if (cursor.input.kind !== "members") {
                setPageTitles(new Map(pageTitles).set(referenceKey({ kind: cursor.input.kind, id }), name))
              }
              onChange(next)
              setCursor(undefined)
            })
            const offset =
              start + (cursor.input.kind === "members" ? name.length + 1 : shortReferenceTitle(name).length) + 1
            cursor.anchor.focus()
            cursor.anchor.setSelectionRange(offset, offset)
          }}
        />
      ) : null}
    </div>
  )
}
