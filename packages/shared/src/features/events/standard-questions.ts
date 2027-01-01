import type { Locale } from "../../core/i18n/locales"
import type { RegistrationQuestionKind, RegistrationQuestionTopic } from "./model"

type StandardQuestion = {
  kind: RegistrationQuestionKind
  required: boolean
  text: Record<Locale, string>
  /** By the key that is stored as the option's label. */
  options: Record<string, Record<Locale, string>>
}

/**
 * The questions whose wording and options the Hub sets, so an answer means the same on every form
 * and can be filled in next time. Keep the option keys: saved answers refer to them.
 */
const STANDARD_QUESTIONS: Record<RegistrationQuestionTopic, StandardQuestion> = {
  meal: {
    kind: "SingleChoice",
    required: true,
    text: { en: "What do you eat?", sv: "Vad äter du?", de: "Was isst du?" },
    options: {
      omnivore: { en: "Omnivore", sv: "Allätare", de: "Alles" },
      pescetarian: { en: "Pescetarian", sv: "Pescetarian", de: "Pescetarisch" },
      vegetarian: { en: "Vegetarian", sv: "Vegetarian", de: "Vegetarisch" },
      vegan: { en: "Vegan", sv: "Vegan", de: "Vegan" }
    }
  },
  diet: {
    kind: "Text",
    required: false,
    text: {
      en: "Allergies or other dietary needs",
      sv: "Allergier eller annan specialkost",
      de: "Allergien oder andere Ernährungsbedürfnisse"
    },
    options: {}
  },
  alcohol: {
    kind: "SingleChoice",
    required: true,
    text: { en: "Drinks", sv: "Dryck", de: "Getränke" },
    options: {
      included: { en: "With alcohol", sv: "Med alkohol", de: "Mit Alkohol" },
      free: { en: "Without alcohol", sv: "Alkoholfritt", de: "Ohne Alkohol" }
    }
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
