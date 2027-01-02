import { mentionToken } from "@csk-hub/shared/features/references"
import { MAX_MESSAGE_BODY_LENGTH } from "@csk-hub/shared/features/messaging/model/message-body"
import { type ComponentProps, useState } from "react"
import { flushSync } from "react-dom"
import { MentionPicker, mentionQuery, type Candidate } from "@/features/references/MentionPicker"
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
  const [cursor, setCursor] = useState<{ anchor: HTMLTextAreaElement; end: number; query: string }>()
  const { display, slice, edit } = mentionText(value, participants)
  function track(anchor: HTMLTextAreaElement) {
    const end = anchor.selectionEnd
    const query = mentionQuery(anchor.value.slice(0, end))
    setCursor(query === undefined || anchor.selectionStart !== end ? undefined : { anchor, end, query })
  }
  return (
    <div className="relative">
      <Textarea
        {...props}
        value={display}
        onChange={(event) => {
          const next = edit(event.target.value)
          if (next.length <= MAX_MESSAGE_BODY_LENGTH) onChange(next)
          track(event.target)
        }}
        onSelect={(event) => track(event.currentTarget)}
      />
      {cursor && value ? (
        <MentionPicker
          anchor={cursor.anchor}
          participants={participants}
          query={cursor.query}
          onClose={() => setCursor(undefined)}
          onSelect={({ id, name }) => {
            const start = cursor.end - cursor.query.length - 1
            const next = `${slice(0, start)}${mentionToken(id)} ${slice(cursor.end, display.length)}`
            if (next.length > MAX_MESSAGE_BODY_LENGTH) return
            // The caret can only move once the name is in the field, and must move before anything more is typed.
            flushSync(() => {
              onChange(next)
              setCursor(undefined)
            })
            const offset = start + name.length + 2
            cursor.anchor.focus()
            cursor.anchor.setSelectionRange(offset, offset)
          }}
        />
      ) : null}
    </div>
  )
}
