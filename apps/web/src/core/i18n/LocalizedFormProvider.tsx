import type { ReactNode } from "react"
import { ValidationMessagesContext } from "@/shared/forms/validation-messages"
import { useValidationMessage } from "./validation-errors"

export function LocalizedFormProvider({ children }: { children: ReactNode }) {
  const format = useValidationMessage()
  return <ValidationMessagesContext value={format}>{children}</ValidationMessagesContext>
}
