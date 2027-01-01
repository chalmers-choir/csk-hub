import { expect, test } from "bun:test"
import type { EventRegistrations } from "../queries"
import { tallyAnswers } from "./answer-tally"

type Question = EventRegistrations["questions"][number]
type Answer = EventRegistrations["confirmed"][number]["answers"][number]

const labels = { yes: "Yes", no: "No" }

function question(kind: Question["kind"], options: string[] = []): Question {
  return {
    id: "q",
    label: "Question",
    kind,
    required: false,
    topic: null,
    options: options.map((label) => ({ id: label, label }))
  }
}

function registration(name: string, answer?: Partial<Answer>): EventRegistrations["confirmed"][number] {
  return {
    id: name,
    userId: name,
    name,
    status: "Registered",
    queuePosition: null,
    registeredAt: new Date(0),
    withdrawnAt: null,
    withdrawnAfterDeadline: false,
    answers: answer ? [{ questionId: "q", text: null, checked: null, optionIds: [], ...answer }] : []
  }
}

function names(tally: ReturnType<typeof tallyAnswers>) {
  return {
    answers: tally.answers.map(({ label, registrations }) => [label, registrations.map(({ name }) => name)]),
    unanswered: tally.unanswered.map(({ name }) => name)
  }
}

test("counts every choice, also one nobody made, and a person under each of theirs", () => {
  const roster = [registration("Ada", { optionIds: ["Meat", "Fish"] }), registration("Bo", { optionIds: ["Fish"] })]
  expect(names(tallyAnswers(question("MultipleChoice", ["Meat", "Fish", "Vegan"]), roster, labels, "en"))).toEqual({
    answers: [
      ["Meat", ["Ada"]],
      ["Fish", ["Ada", "Bo"]],
      ["Vegan", []]
    ],
    unanswered: []
  })
})

test("tells an unticked checkbox from one left unanswered", () => {
  const roster = [registration("Ada", { checked: true }), registration("Bo", { checked: false }), registration("Cy")]
  expect(names(tallyAnswers(question("Checkbox"), roster, labels, "en"))).toEqual({
    answers: [
      ["Yes", ["Ada"]],
      ["No", ["Bo"]]
    ],
    unanswered: ["Cy"]
  })
})

test("groups written answers that say the same, the most common first", () => {
  const roster = [
    registration("Ada", { text: "Gluten" }),
    registration("Bo", { text: "Nuts" }),
    registration("Cy", { text: " nuts " }),
    registration("Di", { text: null })
  ]
  expect(names(tallyAnswers(question("Text"), roster, labels, "en"))).toEqual({
    answers: [
      ["Nuts", ["Bo", "Cy"]],
      ["Gluten", ["Ada"]]
    ],
    unanswered: ["Di"]
  })
})

test("counts an answer about food once for each of its parts", () => {
  const roster = [
    registration("Ada", { text: "Vegan, nut allergy, vegan" }),
    registration("Bo", { text: "Nötallergi" }),
    registration("Cy")
  ]
  expect(names(tallyAnswers({ ...question("Text"), topic: "food" }, roster, labels, "en"))).toEqual({
    answers: [
      ["Nut allergy", ["Ada", "Bo"]],
      ["Vegan", ["Ada"]]
    ],
    unanswered: ["Cy"]
  })
})
