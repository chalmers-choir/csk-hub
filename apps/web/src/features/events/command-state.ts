import type { EventViolation } from "@csk-hub/shared/features/events/model"
import type { CommandState } from "@/shared/forms/command-state"

export type EventCommandError = EventViolation | "invalid-input" | "access-denied" | "unexpected"

export type EventCommandState = CommandState<EventCommandError>
