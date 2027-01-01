import { standardQuestion } from "@csk-hub/shared/features/events/standard-questions"
import { expect, test } from "bun:test"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { EMPTY_EVENT_FORM, eventBody } from "./form-input"

const paragraph = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }]
})

const REHEARSAL: EventFormValues = {
  ...EMPTY_EVENT_FORM,
  type: "Rehearsal",
  title: "KK rehearsal",
  description: paragraph("Bring water"),
  startsAt: "2026-10-21T18:00",
  endsAt: "2026-10-21T21:00",
  // Kept from before the Admin switched to a timed Rehearsal, which shows neither.
  firstDay: "2026-10-21",
  lastDay: "2026-10-22",
  participationMode: "None",
  respondBy: "2026-10-20T12:00",
  leaderUserId: "leader-1",
  contactName: "Eva Berg",
  costInfo: "100 kr",
  targets: [
    { groupId: "kk", voiceFamily: "", voiceCapability: "B2" },
    { groupId: "", voiceFamily: "B", voiceCapability: "" }
  ],
  audienceAll: false,
  includeFormer: true,
  details: [{ label: "Dress code", value: "Kavaj" }]
}

test("the Event body holds only what the form shows, and leaves blank fields out", () => {
  expect(eventBody(REHEARSAL)).toEqual({
    type: "Rehearsal",
    title: "KK rehearsal",
    description: paragraph("Bring water"),
    schedule: { allDay: false, startsAt: "2026-10-21T18:00", endsAt: "2026-10-21T21:00" },
    callTime: undefined,
    respondBy: undefined,
    participationMode: "None",
    locationId: undefined,
    locationText: undefined,
    organiserGroupId: undefined,
    rehearsal: { leaderUserId: "leader-1" },
    gig: { responsibleUserId: undefined, contactName: undefined, contactDetails: undefined },
    social: { costInfo: undefined },
    audienceAll: false,
    audienceMembership: { active: true, passive: false, former: false },
    voiceCapabilityTargetsSupported: true,
    targets: [
      { groupId: "kk", voiceFamily: undefined, voiceCapability: "B2" },
      { groupId: undefined, voiceFamily: "B", voiceCapability: undefined }
    ],
    // Only for everyone in CSK.
    includeFormer: false,
    details: [{ label: "Dress code", value: "Kavaj" }],
    registration: undefined
  })
})

test("an Event for everyone in CSK sends no Targets, even those chosen before changing to everyone", () => {
  expect(eventBody({ ...REHEARSAL, audienceAll: true })).toMatchObject({
    audienceAll: true,
    targets: [],
    includeFormer: true
  })
})

test("an Event for its Targets that everyone may see sends both, and never everyone alone once the Targets are gone", () => {
  const visible = { ...REHEARSAL, visibleToAll: true }
  const { targets } = eventBody(REHEARSAL)
  expect(eventBody(visible)).toMatchObject({ audienceAll: true, targets, includeFormer: true })
  expect(eventBody({ ...visible, targets: [] })).toMatchObject({
    audienceAll: false,
    targets: [],
    includeFormer: false
  })
})

test("a sittning sends its capacity and questions, keeping saved ids and dropping options a kind has none of", () => {
  const sittning = eventBody({
    ...REHEARSAL,
    type: "Social",
    participationMode: "Registration",
    registrationCapacity: " 80 ",
    questions: [
      {
        id: "meal",
        label: "Meal",
        kind: "SingleChoice",
        required: true,
        topic: null,
        options: [
          { id: "meat", label: "Meat" },
          { id: "", label: "Vegetarian" }
        ]
      },
      {
        id: "",
        label: "Alcohol",
        kind: "Checkbox",
        required: false,
        topic: null,
        options: [{ id: "", label: "Left over" }]
      }
    ]
  })
  expect(sittning.registration).toEqual({
    capacity: 80,
    questions: [
      {
        id: "meal",
        label: "Meal",
        kind: "SingleChoice",
        required: true,
        options: [
          { id: "meat", label: "Meat" },
          { id: undefined, label: "Vegetarian" }
        ]
      },
      { id: undefined, label: "Alcohol", kind: "Checkbox", required: false, options: [] }
    ]
  })
  expect(eventBody({ ...REHEARSAL, participationMode: "Registration" }).registration).toEqual({
    capacity: undefined,
    questions: []
  })
})

test("a standard question is sent by its topic alone", () => {
  const question = { ...standardQuestion("food"), id: "", options: [] }
  const body = eventBody({ ...REHEARSAL, participationMode: "Registration", questions: [question] })
  expect(body.registration?.questions).toEqual([{ id: undefined, topic: "food" }])
})

test("an all-day Gig sends its days and its contact", () => {
  const gig = eventBody({
    ...REHEARSAL,
    type: "Gig",
    allDay: true,
    participationMode: "ResponseRequired",
    responsibleUserId: "user-1"
  })
  expect(gig.schedule).toEqual({ allDay: true, firstDay: "2026-10-21", lastDay: "2026-10-22" })
  expect(gig.respondBy).toBe("2026-10-20T12:00")
  expect(gig.rehearsal).toEqual({ leaderUserId: undefined })
  expect(gig.gig).toEqual({ responsibleUserId: "user-1", contactName: "Eva Berg", contactDetails: undefined })
})
