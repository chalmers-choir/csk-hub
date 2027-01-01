import type { RsvpAnswer } from "@csk-hub/shared/features/events/model"
import type { EventAttendanceRoster } from "../queries"

export function differingResponse(
  status: EventAttendanceRoster["members"][number]["status"],
  answer: RsvpAnswer | undefined
): "Yes" | "No" | null {
  if (answer === "Yes" && (status === "Absent" || status === "Excused")) return "Yes"
  if (answer === "No" && status === "Present") return "No"
  return null
}
