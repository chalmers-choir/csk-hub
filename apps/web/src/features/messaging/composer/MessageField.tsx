import { MAX_MESSAGE_BODY_LENGTH } from "@csk-hub/shared/features/messaging/model/message-body"
import { type ComponentProps } from "react"
import { ReferenceTextField, type ReferenceTextFieldHandle } from "@/features/references/editor"

export type MessageFieldHandle = ReferenceTextFieldHandle

export function MessageField(props: Omit<ComponentProps<typeof ReferenceTextField>, "maxLength">) {
  return <ReferenceTextField {...props} maxLength={MAX_MESSAGE_BODY_LENGTH} />
}
