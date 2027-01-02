export {
  MemberMention,
  MessagePreview,
  MessageText,
  InlineReferenceText,
  Reference,
  PageReferenceLabel
} from "./Reference"
export { memberReferenceName, mentionLabel, useMemberNames, useReferenceNames } from "./queries"
export { documentReferences, nodeReference, referenceKey, shortReferenceTitle, type ReferenceTarget } from "./labels"
export { ReferencePicker, type Candidate } from "./MentionPicker"
export { referenceInput, referenceHref, type ReferenceInput } from "./reference-input"

export { DocumentReferenceGate } from "./DocumentReferenceGate"
