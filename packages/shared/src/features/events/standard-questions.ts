import type { Locale } from "../../core/i18n/locales"
import type { RegistrationQuestionKind, RegistrationQuestionTopic } from "./model"

type Wording = Record<Locale, string>

type StandardQuestion = {
  kind: RegistrationQuestionKind
  required: boolean
  text: Wording
  /** By the key that is stored as the option's label. */
  options: Record<string, Wording>
  /** For a written answer of several parts, separated by commas. */
  parts?: {
    description: Wording
    suggestions: Wording[]
    /** What leaving the question blank means. */
    blank: Wording
  }
}

/**
 * The questions whose wording the Hub sets, so an answer means the same on every form.
 * Keep the option keys: saved answers refer to them.
 */
const STANDARD_QUESTIONS: Record<RegistrationQuestionTopic, StandardQuestion> = {
  food: {
    kind: "Text",
    required: false,
    text: { en: "Food fuss", sv: "Matgnäll", de: "Essensgemecker" },
    options: {},
    parts: {
      description: {
        en: "Diet and allergies. Leave blank if you eat everything.",
        sv: "Kost och allergier. Lämna tomt om du äter allt.",
        de: "Ernährung und Allergien. Leer lassen, wenn du alles isst."
      },
      suggestions: [
        { en: "Vegan", sv: "Vegan", de: "Vegan" },
        { en: "Vegetarian", sv: "Vegetarian", de: "Vegetarisch" },
        { en: "Pescetarian", sv: "Pescetarian", de: "Pescetarisch" },
        { en: "Gluten-free", sv: "Glutenfritt", de: "Glutenfrei" },
        { en: "Lactose-free", sv: "Laktosfritt", de: "Laktosefrei" },
        { en: "Nut allergy", sv: "Nötallergi", de: "Nussallergie" }
      ],
      blank: { en: "Eats everything", sv: "Äter allt", de: "Isst alles" }
    }
  },
  drinks: {
    kind: "SingleChoice",
    required: true,
    text: { en: "Drink with the meal", sv: "Måltidsdryck", de: "Getränk zum Essen" },
    options: {
      included: { en: "With alcohol", sv: "Med alkohol", de: "Mit Alkohol" },
      free: { en: "Without alcohol", sv: "Alkoholfritt", de: "Ohne Alkohol" }
    }
  },
  song: {
    kind: "Text",
    required: false,
    text: {
      en: "I would like to sing the song …",
      sv: "Jag vill sjunga sången …",
      de: "Ich möchte dieses Lied singen …"
    },
    options: {}
  }
}

/** The question as it is stored, with its topic and option keys in place of text. */
export function standardQuestion(topic: RegistrationQuestionTopic) {
  const { kind, required, options } = STANDARD_QUESTIONS[topic]
  return { topic, label: topic, kind, required, options: Object.keys(options).map((label) => ({ label })) }
}

type Worded = { topic: RegistrationQuestionTopic | null; label: string; options: { label: string }[] }

/** The question with its text in the reader's language. An organiser's own question stays as written. */
export function localizedQuestion<Question extends Worded>(question: Question, locale: Locale): Question {
  if (question.topic === null) return question
  const { text, options } = STANDARD_QUESTIONS[question.topic]
  return {
    ...question,
    label: text[locale],
    options: question.options.map((option) => ({ ...option, label: options[option.label]?.[locale] ?? option.label }))
  }
}

export function localizedQuestions<Question extends Worded>(questions: Question[], locale: Locale) {
  return questions.map((question) => localizedQuestion(question, locale))
}

/** What helps someone write an answer of several parts. Null for any other question. */
export function answerParts(topic: RegistrationQuestionTopic | null, locale: Locale) {
  const parts = topic && STANDARD_QUESTIONS[topic].parts
  if (!parts) return null
  const { description, suggestions, blank } = parts
  return {
    description: description[locale],
    suggestions: suggestions.map((text) => text[locale]),
    blank: blank[locale]
  }
}

/** The parts of a written answer. A suggestion picked in another language reads as in the reader's. */
export function splitAnswer(topic: RegistrationQuestionTopic | null, text: string, locale: Locale) {
  const parts = topic && STANDARD_QUESTIONS[topic].parts
  if (!parts) return [text]
  return commaSeparated(text).map(
    (part) => parts.suggestions.find((wording) => Object.values(wording).some(sameAs(part)))?.[locale] ?? part
  )
}

/** Adds the suggestion to a written answer, or takes it out when it is there. */
export function toggledPart(text: string, suggestion: string) {
  const parts = commaSeparated(text)
  const others = parts.filter((part) => !sameAs(suggestion)(part))
  return (others.length < parts.length ? others : [...parts, suggestion]).join(", ")
}

function commaSeparated(text: string) {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
}

function sameAs(text: string) {
  return (other: string) => other.toLocaleLowerCase("sv") === text.toLocaleLowerCase("sv")
}
