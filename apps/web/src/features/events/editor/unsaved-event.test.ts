import { describe, expect, test } from "bun:test"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { eventFormVersion, parseStoredEvent } from "./unsaved-event"

const SAVED: EventFormValues = {
  type: "Gig",
  title: "Alumnikväll",
  description: null,
  allDay: false,
  startsAt: "2026-11-14T17:00",
  endsAt: "2026-11-14T19:00",
  firstDay: "2026-11-14",
  lastDay: "2026-11-14",
  callTime: "",
  respondBy: "",
  participationMode: "ResponseRequired",
  locationId: "",
  locationText: "",
  organiserGroupId: "",
  leaderUserId: "",
  responsibleUserId: "",
  contactName: "Eva Berg",
  contactDetails: "",
  costInfo: "",
  targets: [],
  audienceAll: true,
  visibleToAll: false,
  includeFormer: false,
  details: [],
  registrationCapacity: "",
  questions: []
}

const paragraph = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }]
})

describe("the Event form's unsaved copy", () => {
  test("survives storage: a copy reads back as the same form values", () => {
    const values: EventFormValues = {
      ...SAVED,
      description: paragraph("Kavaj"),
      audienceMembership: { active: true, passive: false, former: false },
      targets: [{ groupId: "kk", voiceFamily: "", voiceCapability: "B2", pastGroupType: "", includesSitting: false }],
      audienceAll: false,
      visibleToAll: true,
      includeFormer: true,
      registrationCapacity: "40",
      questions: [
        {
          id: "",
          label: "Meal",
          kind: "SingleChoice",
          required: true,
          topic: "drinks",
          options: [{ id: "", label: "Fish" }]
        }
      ]
    }
    expect(parseStoredEvent(JSON.parse(JSON.stringify(values)))).toEqual(values)
  })

  test("throws away a copy this form could not have written", () => {
    expect(parseStoredEvent(null)).toBeNull()
    expect(parseStoredEvent({ ...SAVED, type: "Picnic" })).toBeNull()
    expect(parseStoredEvent({ ...SAVED, participationMode: undefined })).toBeNull()
    expect(parseStoredEvent({ ...SAVED, questions: [{ label: "Meal", kind: "Essay" }] })?.questions).toEqual([])
    const [question] =
      parseStoredEvent({ ...SAVED, questions: [{ label: "Meal", kind: "Text", topic: "car" }] })?.questions ?? []
    expect(question?.topic).toBeNull()
  })

  test("restores only valid voice families without silently broadening the audience", () => {
    for (const voiceFamily of ["S", "A", "T", "B", ""] as const) {
      const values = {
        ...SAVED,
        targets: [
          {
            groupId: "kk",
            voiceFamily,
            voiceCapability: "" as const,
            pastGroupType: "" as const,
            includesSitting: false
          }
        ]
      }
      expect(parseStoredEvent(values)).toEqual(values)
    }
    for (const voiceFamily of ["B1", "unknown", null, undefined, 1]) {
      expect(parseStoredEvent({ ...SAVED, targets: [{ groupId: "kk", voiceFamily }] })).toBeNull()
    }
  })

  test("a copy that never said who it was for does not become one for everyone", () => {
    const { audienceAll: _, ...older } = SAVED
    expect(parseStoredEvent(older)?.audienceAll).toBe(false)
  })

  test("tells versions of the saved Event apart by their content", () => {
    expect(eventFormVersion(SAVED)).toBe(eventFormVersion({ ...SAVED }))
    expect(eventFormVersion(SAVED)).not.toBe(eventFormVersion({ ...SAVED, title: "Alumnikväll 2" }))
  })
})
